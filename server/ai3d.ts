import { GoogleGenAI } from '@google/genai';
import {
  normalizeAiBlueprint,
  synthesizeProcedural3DBlueprint,
  type AiGenerated3DBlueprint,
} from '../src/lib/threeBuilder.ts';

const BLUEPRINT_JSON_SCHEMA = {
  type: 'object',
  properties: {
    name: { type: 'string' },
    category: { type: 'string' },
    summary: { type: 'string' },
    recommendedFinish: {
      type: 'string',
      enum: ['titanium', 'gold', 'crimson', 'sapphire', 'carbon'],
    },
    suggestedParticlePreset: { type: 'string' },
    parts: {
      type: 'array',
      minItems: 4,
      maxItems: 12,
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          label: { type: 'string' },
          role: { type: 'string', enum: ['primary', 'secondary', 'accent'] },
          shape: {
            type: 'string',
            enum: [
              'box',
              'sphere',
              'cylinder',
              'cone',
              'torus',
              'capsule',
              'octahedron',
              'torus_knot',
              'lathe_vessel',
              'extrude_hex',
              'tube_arch',
            ],
          },
          position: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 },
          rotation: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 },
          scale: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 },
          colorHex: { type: 'string' },
          metalness: { type: 'number' },
          roughness: { type: 'number' },
          emissiveIntensity: { type: 'number' },
        },
        required: [
          'id',
          'label',
          'role',
          'shape',
          'position',
          'rotation',
          'scale',
          'colorHex',
          'metalness',
          'roughness',
          'emissiveIntensity',
        ],
      },
    },
  },
  required: ['name', 'category', 'summary', 'recommendedFinish', 'parts'],
};

function extractInteractionText(interaction: unknown): string {
  const rec = interaction as {
    output_text?: string;
    outputs?: Array<{ type?: string; text?: string }>;
    steps?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>;
  };
  if (typeof rec?.output_text === 'string' && rec.output_text.trim()) {
    return rec.output_text.trim();
  }
  const steps = Array.isArray(rec?.steps) ? rec.steps : [];
  for (let i = steps.length - 1; i >= 0; i -= 1) {
    if (steps[i]?.type === 'model_output' && Array.isArray(steps[i]?.content)) {
      const joined = steps[i].content!
        .filter((c) => c.type === 'text' && typeof c.text === 'string')
        .map((c) => c.text!)
        .join('')
        .trim();
      if (joined) return joined;
    }
  }
  const outputs = Array.isArray(rec?.outputs) ? rec.outputs : [];
  for (let i = outputs.length - 1; i >= 0; i -= 1) {
    if (outputs[i]?.type === 'text' && typeof outputs[i]?.text === 'string') {
      return outputs[i].text!.trim();
    }
  }
  return '';
}

function stripJsonFence(text: string): string {
  const trimmed = text.trim();
  if (trimmed.startsWith('```')) {
    return trimmed.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  }
  return trimmed;
}

export async function generateAi3DObjectBlueprint(params: {
  prompt: string;
  accentHex?: string;
  mode?: 'object' | 'scene';
}): Promise<{ blueprint: AiGenerated3DBlueprint; provider: 'gemini' | 'parametric-cloud' }> {
  const prompt = params.prompt.trim();
  const accentHex = params.accentHex || '#38BDF8';
  const geminiKey = process.env.GEMINI_API_KEY;

  if (geminiKey) {
    const ai = new GoogleGenAI({
      apiKey: geminiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    const candidateModels = ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'] as const;

    for (const model of candidateModels) {
      try {
        const interaction = await ai.interactions.create({
          model,
          store: false,
          system_instruction:
            'You are a senior 3D technical artist and Blender procedural sculptor. Design a composite 5 to 10 part 3D object assembly grounded flush on the Y=0 studio floor (all parts positioned around X in [-2.2,2.2], Y in [0.1,2.6], Z in [-2.2,2.2]). Vary roughness by at least 0.25 between primary matte structural parts and secondary metallic/glass details. Output ONLY valid JSON matching the schema.',
          input: JSON.stringify({
            request: prompt,
            mode: params.mode || 'object',
            accentHex,
            coordinateConvention: 'Three.js Y-up meters, floor at y=0, hero centered around (0,1,0)',
          }),
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: BLUEPRINT_JSON_SCHEMA,
          } as any,
          ...(model === 'gemini-4-hydrogen'
            ? { generation_config: { thinking_level: 'low' as const } }
            : {}),
        });

        const rawText = extractInteractionText(interaction);
        if (rawText) {
          const parsed = JSON.parse(stripJsonFence(rawText)) as Partial<AiGenerated3DBlueprint>;
          return {
            blueprint: normalizeAiBlueprint(parsed, prompt, accentHex),
            provider: 'gemini',
          };
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const isTransient = /503|429|UNAVAILABLE|service_unavailable|high demand/i.test(msg);
        if (isTransient && model === 'gemini-4-hydrogen') {
          continue;
        }
        console.warn(`Gemini 3D object blueprint generation (${model}) using parametric fallback: ${msg}`);
        break;
      }
    }
  }

  return {
    blueprint: synthesizeProcedural3DBlueprint(prompt, accentHex),
    provider: 'parametric-cloud',
  };
}
