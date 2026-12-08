import {
  caseHistoryToolArgsSchema,
  knowledgeToolArgsSchema,
  weatherToolArgsSchema,
} from '../schemas/agentSchemas.js';
import { runCaseHistoryTool } from './caseHistoryTool.js';
import { runKnowledgeTool } from './knowledgeTool.js';
import { runWeatherTool } from './weatherTool.js';

const TOOL_DEFINITIONS = {
  get_weather_intelligence: {
    declaration: {
      name: 'get_weather_intelligence',
      description:
        'Resolves a location name via Open-Meteo geocoding and retrieves current weather plus a 1-to-7-day forecast (temperature, rainfall, rain probability, humidity, wind) for farming decisions.',
      parametersJsonSchema: {
        type: 'object',
        properties: {
          location: {
            type: 'string',
            description:
              'City, town, district, or village name (preferably in English/transliterated text, e.g., "Guntur, Andhra Pradesh" or "Warangal, Telangana").',
          },
          days: {
            type: 'integer',
            description: 'Number of forecast days between 1 and 7 (default 3).',
          },
        },
        required: ['location'],
      },
    },
    schema: weatherToolArgsSchema,
    handler: runWeatherTool,
  },
  search_agricultural_knowledge: {
    declaration: {
      name: 'search_agricultural_knowledge',
      description:
        'Searches the curated, extension-sourced FarmSaathi agricultural knowledge base (focused on Andhra Pradesh & Telangana crops: paddy/rice, cotton, chilli, groundnut, maize, and weather-safe practices). Always use English search terms.',
      parametersJsonSchema: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description:
              'Concise English keywords describing the crop issue, irrigation question, or pest/disease topic (e.g., "chilli leaf curl thrips irrigation", "paddy stem borer ipm").',
          },
          crop: {
            type: 'string',
            description:
              'Optional crop name in English, e.g., "paddy", "rice", "cotton", "chilli", "groundnut", or "maize".',
          },
          topic: {
            type: 'string',
            description:
              'Optional topic filter, e.g., "irrigation", "pest_disease_ipm", "weather_advisory", or "irrigation_nutrition".',
          },
        },
        required: ['query'],
      },
    },
    schema: knowledgeToolArgsSchema,
    handler: runKnowledgeTool,
  },
  search_farmer_case_history: {
    declaration: {
      name: 'search_farmer_case_history',
      description:
        'Retrieves the authenticated farmer’s own previously saved farming cases (newest first). Invoke ONLY when the farmer explicitly asks to refer to, compare, continue, or recall their previous farming cases. Do not call automatically for ordinary questions.',
      parametersJsonSchema: {
        type: 'object',
        properties: {
          limit: {
            type: 'integer',
            description: 'Maximum number of recent saved cases to retrieve (1 to 5, default 3).',
          },
          crop: {
            type: 'string',
            enum: ['paddy', 'cotton', 'chilli', 'groundnut', 'maize'],
            description: 'Optional crop filter.',
          },
        },
      },
    },
    schema: caseHistoryToolArgsSchema,
    handler: runCaseHistoryTool,
  },
};

export const functionDeclarations = Object.values(TOOL_DEFINITIONS).map(
  (tool) => tool.declaration,
);

export async function executeRegisteredTool(name, rawArgs, { signal, userContext } = {}) {
  if (signal?.aborted) {
    throw signal.reason || new DOMException('The operation was aborted', 'AbortError');
  }

  const tool = TOOL_DEFINITIONS[name];
  if (!tool) {
    return {
      ok: false,
      validatedArgs: rawArgs ?? {},
      error: `Unknown tool "${name}". Available tools: ${Object.keys(TOOL_DEFINITIONS).join(', ')}.`,
    };
  }

  const parsed = tool.schema.safeParse(rawArgs ?? {});
  if (!parsed.success) {
    return {
      ok: false,
      validatedArgs: rawArgs ?? {},
      error: 'Invalid tool arguments.',
      details: parsed.error.flatten().fieldErrors,
    };
  }

  try {
    const data = await tool.handler(parsed.data, { signal, userContext });
    return {
      ok: true,
      validatedArgs: parsed.data,
      data,
    };
  } catch (error) {
    if (error?.name === 'AbortError' || signal?.aborted) {
      throw error;
    }
    return {
      ok: false,
      validatedArgs: parsed.data,
      error: error?.message || `Tool "${name}" execution failed.`,
    };
  }
}
