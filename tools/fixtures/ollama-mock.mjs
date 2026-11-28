import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

export const ollamaModel = 'qwen3:4b-instruct-2507-q4_K_M';

// Petición y respuesta sintéticas de CONTRACTS.md §6.
export const chatRequest = {
  model: ollamaModel,
  messages: [
    {
      role: 'system',
      content: 'Adapta la actividad de la docente. Conserva su idea y orden. Usa frases cortas, sin nombres. Devuelve solo JSON del esquema.',
    },
    {
      role: 'user',
      content: 'Base: Tiras y recta, guía IES de fracciones. Doblar, pintar, contrastar, contar. Matemática M.3.1.39, denominador común. En 10 de 20 aparece suma por componentes, ejemplo del banco 2/5. Fallan en paso 1. Hay 8 minutos y papel. Termina con una pregunta.',
    },
  ],
  format: {
    type: 'object',
    additionalProperties: false,
    required: ['titulo', 'objetivo', 'materiales', 'pasos', 'minutos', 'pregunta_cierre'],
    properties: {
      titulo: { type: 'string', minLength: 1, maxLength: 60 },
      objetivo: { type: 'string', minLength: 1, maxLength: 160 },
      materiales: { type: 'array', maxItems: 5, items: { type: 'string' } },
      pasos: { type: 'array', minItems: 3, maxItems: 5, items: { type: 'string', minLength: 1, maxLength: 160 } },
      minutos: { type: 'integer', minimum: 5, maximum: 20 },
      pregunta_cierre: { type: 'string', minLength: 1, maxLength: 120 },
    },
  },
  stream: false,
  think: false,
  keep_alive: '30m',
  options: { temperature: 0.2, num_ctx: 4096, num_predict: 500, seed: 42 },
};

const activity = {
  titulo: 'Dos tiras del mismo largo',
  objetivo: 'Reconocer partes del mismo tamaño.',
  materiales: ['papel'],
  pasos: [
    'Doblen tiras iguales en medios y tercios.',
    'Pinten una mitad y un tercio.',
    'Comparen dos quintos con una mitad en la recta.',
    'Marquen sextos y cuenten las partes pintadas.',
  ],
  minutos: 8,
  pregunta_cierre: '¿Cómo representarían un cuarto más una mitad?',
};

function responseWithContent(content) {
  return { model: ollamaModel, message: { role: 'assistant', content }, done: true };
}

export const chatResponse = responseWithContent(JSON.stringify(activity));

const scenarios = new Set(['ia_ok', 'json_invalido', 'material_ajeno', 'modelo_ausente', 'sin_red', 'timeout']);
const maxBodyBytes = 32 * 1024;
const privateFields = /\b(?:alias_hash|numero_lista|codigo_estudiante|respuesta_individual|token_docente|sesion_alumno)\b|\bEST-\d+\b/i;

function isChatRequest(body) {
  if (body === null || typeof body !== 'object') return false;

  const { messages, ...settings } = body;
  const { messages: exampleMessages, ...expectedSettings } = chatRequest;
  return isDeepStrictEqual(settings, expectedSettings)
    && Array.isArray(messages)
    && messages.length === exampleMessages.length
    && messages.every((message, index) => message !== null
      && typeof message === 'object'
      && isDeepStrictEqual(Object.keys(message).sort(), ['content', 'role'])
      && message.role === exampleMessages[index].role
      && typeof message.content === 'string'
      && message.content.trim().length > 0
      && !privateFields.test(message.content));
}

function sendJson(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(body));
}

export function createOllamaMock({ scenario = 'ia_ok', log = () => {} } = {}) {
  if (!scenarios.has(scenario)) throw new Error(`Escenario Ollama mock desconocido: ${scenario}`);
  let chatCalls = 0;

  return createServer(async (request, response) => {
    if (scenario === 'sin_red') {
      log({ event: 'disconnect', method: request.method });
      request.socket.destroy();
      return;
    }
    if (request.method === 'GET' && request.url === '/api/tags') {
      sendJson(response, 200, { models: scenario === 'modelo_ausente' ? [] : [{ name: ollamaModel }] });
      return;
    }
    if (request.method !== 'POST' || request.url !== '/api/chat') {
      sendJson(response, 501, { error: 'Ruta fuera del contrato del mock.' });
      return;
    }
    if (!/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] ?? '')) {
      sendJson(response, 415, { error: 'Se requiere application/json.' });
      return;
    }

    const chunks = [];
    let bytes = 0;
    let body;
    try {
      for await (const chunk of request) {
        bytes += chunk.length;
        if (bytes > maxBodyBytes) {
          sendJson(response, 413, { error: 'Petición demasiado grande.' });
          return;
        }
        chunks.push(chunk);
      }
      body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      if (!response.destroyed) sendJson(response, 400, { error: 'JSON inválido.' });
      return;
    }

    if (!isChatRequest(body)) {
      sendJson(response, 422, { error: 'Petición fuera del contrato de Ollama.' });
      return;
    }
    chatCalls += 1;
    log({ event: 'chat', scenario, call: chatCalls });

    if (scenario === 'modelo_ausente') {
      sendJson(response, 404, { error: `model '${ollamaModel}' not found` });
      return;
    }
    if (scenario === 'timeout') {
      const timer = setTimeout(() => sendJson(response, 200, chatResponse), 56_000);
      response.once('close', () => clearTimeout(timer));
      return;
    }
    if (scenario === 'json_invalido') {
      sendJson(response, 200, responseWithContent('{'));
      return;
    }
    if (scenario === 'material_ajeno' && chatCalls <= 2) {
      sendJson(response, 200, responseWithContent(JSON.stringify({ ...activity, materiales: ['cartón'] })));
      return;
    }
    sendJson(response, 200, chatResponse);
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const scenario = process.env.OLLAMA_MOCK_SCENARIO ?? 'ia_ok';
  const port = Number(process.env.PORT ?? 11434);
  const server = createOllamaMock({ scenario, log: (entry) => console.log(JSON.stringify(entry)) });
  server.listen(port, '0.0.0.0', () => {
    console.log(JSON.stringify({ event: 'listening', port: server.address().port, scenario }));
  });
}
