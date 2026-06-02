#!/usr/bin/env node
/**
 * Evinly MCP server — client léger au-dessus de l'API REST Evinly.
 *
 * Permet à Claude Desktop, Cursor, ChatGPT (et tout client MCP) de lancer des
 * analyses de conformité Loi Évin via l'API Evinly, authentifiées par la clé API
 * de l'utilisateur. AUCUN secret backend requis — seulement EVINLY_API_KEY.
 *
 * Variables d'environnement :
 *   EVINLY_API_KEY        (requis)  clé `evly_live_...` créée dans le dashboard Evinly
 *   EVINLY_API_BASE_URL   (option)  défaut https://api.loievin.fr/v1
 *   EVINLY_TIMEOUT_MS     (option)  défaut 120000 (le pipeline peut prendre 15-60 s)
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

// En stdio, stdout est réservé aux trames JSON-RPC : on garde tout log parasite
// sur stderr (le transport MCP écrit ses trames via process.stdout directement).
const logErr = (...args: unknown[]): void => console.error(...args);
console.log = logErr;
console.info = logErr;
console.debug = logErr;

const API_BASE = (process.env.EVINLY_API_BASE_URL ?? 'https://api.loievin.fr/v1').replace(/\/+$/, '');
const API_KEY = process.env.EVINLY_API_KEY ?? '';
const TIMEOUT_MS = Number(process.env.EVINLY_TIMEOUT_MS) || 120_000;

interface SourceCitation { type: string; title: string; reference: string; date?: string }
interface Point {
  element: string;
  explanation: string;
  legalBasis?: string;
  riskLevel?: string;
  recommendation?: string;
  jurisprudence?: string;
}
interface EvinResult {
  score: number;
  verdict: string;
  summary: string;
  conformePoints: Point[];
  pointsDeVigilance: Point[];
  interdictionsFormelles: Point[];
  sources: SourceCitation[];
  judgeDefenseScore: number;
  judgeContradicteurScore: number;
  arbitrageDetails: string;
  generalAnswer?: string;
}

type ApiResult<T> = { data: T } | { error: string };

async function postJson<T>(path: string, body: unknown): Promise<ApiResult<T>> {
  if (!API_KEY) {
    return {
      error:
        'Clé manquante : définissez EVINLY_API_KEY dans la config MCP. ' +
        'Créez une clé sur https://app.loievin.fr → onglet API (plan Premium requis).',
    };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const raw = await res.text();
    let json: unknown = null;
    try { json = raw ? JSON.parse(raw) : null; } catch { /* réponse non-JSON */ }

    if (!res.ok) {
      if (res.status === 401) return { error: 'Clé API invalide ou révoquée (401). Vérifiez EVINLY_API_KEY.' };
      if (res.status === 402) return { error: "Quota épuisé (402). Renouvelez l'abonnement ou achetez des crédits sur app.loievin.fr." };
      if (res.status === 403) return { error: "Accès API non disponible (403) : nécessite un plan Premium avec l'accès API activé." };
      if (res.status === 429) return { error: 'Limite de débit atteinte (429) : 30 analyses/h par clé. Réessayez dans quelques minutes.' };
      const j = json as { message?: string; error?: string } | null;
      return { error: `Erreur API ${res.status} : ${j?.message ?? j?.error ?? raw ?? 'erreur inconnue'}` };
    }
    return { data: json as T };
  } catch (err) {
    const e = err as { name?: string; message?: string };
    if (e.name === 'AbortError') {
      return { error: `Délai dépassé (>${Math.round(TIMEOUT_MS / 1000)} s). Le pipeline Evinly peut être long ; réessayez.` };
    }
    return { error: `Connexion à l'API Evinly échouée (${API_BASE}) : ${e.message ?? 'erreur inconnue'}` };
  } finally {
    clearTimeout(timer);
  }
}

function formatResult(r: EvinResult): string {
  if (r.generalAnswer) {
    const parts = [`## Réponse\n\n${r.generalAnswer}`];
    if (r.sources?.length) {
      parts.push(`\n## Sources\n${r.sources.map((s) => `- [${s.type}] ${s.title} — ${s.reference}`).join('\n')}`);
    }
    return parts.join('\n');
  }
  const lines: string[] = [
    `## Verdict : ${r.verdict} (${r.score}/100)`,
    '',
    `**Résumé :** ${r.summary}`,
    '',
    `Scores — Défense : ${r.judgeDefenseScore}/100 | Contradicteur : ${r.judgeContradicteurScore}/100`,
    '',
  ];
  if (r.interdictionsFormelles?.length) {
    lines.push('## Interdictions formelles');
    r.interdictionsFormelles.forEach((it) => lines.push(`- **${it.element}** : ${it.explanation}${it.legalBasis ? ` (${it.legalBasis})` : ''}`));
    lines.push('');
  }
  if (r.pointsDeVigilance?.length) {
    lines.push('## Points de vigilance');
    r.pointsDeVigilance.forEach((it) => {
      lines.push(`- **${it.element}**${it.riskLevel ? ` [${it.riskLevel}]` : ''} : ${it.explanation}`);
      if (it.recommendation) lines.push(`  → ${it.recommendation}`);
    });
    lines.push('');
  }
  if (r.conformePoints?.length) {
    lines.push('## Points conformes');
    r.conformePoints.forEach((it) => lines.push(`- **${it.element}** : ${it.explanation}${it.legalBasis ? ` (${it.legalBasis})` : ''}`));
    lines.push('');
  }
  if (r.sources?.length) {
    lines.push('## Sources');
    r.sources.forEach((s) => lines.push(`- [${s.type}] ${s.title} — ${s.reference}`));
  }
  if (r.arbitrageDetails) lines.push('', "## Détails de l'arbitrage", r.arbitrageDetails);
  return lines.join('\n');
}

const ok = (text: string) => ({ content: [{ type: 'text' as const, text }] });
const fail = (text: string) => ({ content: [{ type: 'text' as const, text }], isError: true });

async function analyze(body: Record<string, unknown>) {
  const res = await postJson<{ success: boolean; result: EvinResult }>('/analyze', body);
  if ('error' in res) return fail(res.error);
  if (!res.data?.result) return fail('Réponse API inattendue (résultat absent).');
  return ok(formatResult(res.data.result));
}

const server = new McpServer({ name: 'evinly', version: '0.1.0' });

server.tool(
  'analyze_brand_name',
  "Analyse la conformité d'un nom de marque ou de produit alcoolisé avec la Loi Évin",
  {
    name: z.string().describe('Le nom de marque ou de produit à analyser'),
    context: z.string().optional().describe('Contexte additionnel (type de produit, marché cible)'),
  },
  async ({ name, context }) => analyze({ type: 'brand_name', textContent: name, context }),
);

server.tool(
  'analyze_slogan',
  "Analyse la conformité d'un slogan ou d'une accroche publicitaire pour une boisson alcoolisée",
  {
    slogan: z.string().describe("Le slogan ou l'accroche à analyser"),
    context: z.string().optional().describe('Contexte additionnel'),
  },
  async ({ slogan, context }) => analyze({ type: 'slogan', textContent: slogan, context }),
);

server.tool(
  'analyze_concept',
  "Évalue la conformité d'un concept créatif ou d'une idée de communication pour une boisson alcoolisée",
  {
    concept: z.string().describe('Description du concept créatif'),
    context: z.string().optional().describe('Contexte additionnel'),
  },
  async ({ concept, context }) => analyze({ type: 'concept', textContent: concept, context }),
);

server.tool(
  'analyze_social_post',
  "Analyse la conformité d'un post réseaux sociaux pour une boisson alcoolisée",
  {
    content: z.string().describe('Texte du post (légende, hashtags, description)'),
    platform: z
      .enum(['instagram', 'tiktok', 'linkedin', 'x', 'facebook', 'youtube', 'other'])
      .optional()
      .describe('Plateforme cible'),
    context: z.string().optional().describe('Contexte additionnel (produit, marque, cible)'),
  },
  async ({ content, platform, context }) =>
    analyze({ type: 'social_post', textContent: content, caption: content, platform, context }),
);

server.tool(
  'ask_evin_question',
  'Pose une question générale sur la Loi Évin et la réglementation alcool en France',
  {
    question: z.string().describe('La question à poser'),
    context: z.string().optional().describe('Contexte additionnel'),
  },
  async ({ question, context }) => analyze({ type: 'general_question', textContent: question, context }),
);

server.tool(
  'suggest_fix',
  "Propose une reformulation conforme d'un contenu marketing problématique",
  {
    analysisType: z
      .enum(['brand_name', 'slogan', 'concept', 'social_post'])
      .describe('Type de contenu à reformuler'),
    originalContent: z.string().describe('Le contenu original à rendre conforme'),
    context: z.string().optional().describe('Contexte additionnel'),
  },
  async ({ analysisType, originalContent, context }) => {
    const res = await postJson<{
      success: boolean;
      suggestion: { rewritten: string; changes: Array<{ before: string; after: string; reason: string }>; rationale: string };
    }>('/suggest-fix', { analysisType, originalContent, context });
    if ('error' in res) return fail(res.error);
    const s = res.data?.suggestion;
    if (!s) return fail('Réponse API inattendue (suggestion absente).');
    const lines = [`## Reformulation conforme\n\n${s.rewritten}`, '', '## Changements'];
    s.changes?.forEach((c) => lines.push(`- « ${c.before} » → « ${c.after} » — ${c.reason}`));
    if (s.rationale) lines.push('', `## Pourquoi\n${s.rationale}`);
    return ok(lines.join('\n'));
  },
);

async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(
    `[evinly-mcp] running on stdio — API: ${API_BASE}${API_KEY ? '' : '  ⚠️ EVINLY_API_KEY manquante'}`,
  );
}

main().catch((err) => {
  console.error('[evinly-mcp] fatal:', err);
  process.exit(1);
});
