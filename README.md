# evinly-mcp

Serveur [MCP](https://modelcontextprotocol.io) pour **[Evinly](https://app.loievin.fr)** — l'analyse de conformité à la **Loi Évin** pour le marketing des boissons alcoolisées, directement dans Claude Desktop, Cursor, ou tout client MCP.

Chaque analyse passe par le pipeline 3 juges d'Evinly (défense, contradicteur, arbitre) et renvoie un verdict scoré, argumenté et sourcé (articles du Code de la santé publique + jurisprudence).

## Prérequis

- **Node.js ≥ 18**
- Une **clé API Evinly** (`evly_live_...`) — créez-la dans votre dashboard : [app.loievin.fr](https://app.loievin.fr) → onglet **API**. L'accès API nécessite un plan **Premium**.

## Installation

Aucune installation manuelle : votre client MCP lance le serveur via `npx`.

### Claude Desktop

Ouvrez **Settings → Developer → Edit Config** et ajoutez :

```json
{
  "mcpServers": {
    "evinly": {
      "command": "npx",
      "args": ["-y", "evinly-mcp"],
      "env": {
        "EVINLY_API_KEY": "evly_live_votre_cle_ici"
      }
    }
  }
}
```

Redémarrez Claude Desktop. Les outils Evinly apparaissent dans le menu **+** (ou Settings → Developer doit afficher `evinly: running`).

> **Windows** : si le serveur ne démarre pas, remplacez `"command": "npx"` par `"command": "cmd"` et `"args": ["/c", "npx", "-y", "evinly-mcp"]`.

### Cursor / autres clients

Même principe : commande `npx -y evinly-mcp` avec la variable d'environnement `EVINLY_API_KEY`.

## Outils exposés

| Outil | Description |
|-------|-------------|
| `analyze_brand_name` | Conformité d'un nom de marque / produit |
| `analyze_slogan` | Conformité d'un slogan ou d'une accroche |
| `analyze_concept` | Conformité d'un concept créatif |
| `analyze_social_post` | Conformité d'un post réseaux sociaux |
| `ask_evin_question` | Question générale sur la Loi Évin |
| `suggest_fix` | Reformulation conforme d'un contenu problématique |

> Les analyses d'**étiquette** et de **campagne** (basées sur l'image) restent disponibles dans l'application web [app.loievin.fr](https://app.loievin.fr).

## Configuration

| Variable | Requis | Défaut | Description |
|----------|--------|--------|-------------|
| `EVINLY_API_KEY` | ✅ | — | Clé API `evly_live_...` |
| `EVINLY_API_BASE_URL` | — | `https://api.loievin.fr/v1` | Base de l'API (override pour self-host / dev) |
| `EVINLY_TIMEOUT_MS` | — | `120000` | Timeout par requête (le pipeline prend 15-60 s) |

## Exemple

> « Analyse le nom de marque "Yves Resse" avec Evinly »

→ appelle `analyze_brand_name` et renvoie le verdict (ici **NON_CONFORME** — jeu de mots phonétique avec « ivresse »), les articles applicables (L3323-2, L3323-4) et une recommandation.

## Limites

- **150 analyses / mois** incluses (plan Premium) — au-delà : erreur `quota_exceeded`, réinitialisé le 1er du mois. (Entreprise : volume illimité.)
- **30 analyses / heure** par clé API (protection anti-rafale).
- Les résultats ne constituent pas un avis juridique et n'engagent pas la responsabilité d'Evinly. Données légales : API Légifrance (DILA), [Licence Ouverte Etalab 2.0](https://www.etalab.gouv.fr/).

## Licence

MIT — voir [LICENSE](./LICENSE). L'API Evinly elle-même est un service propriétaire ([CGU](https://app.loievin.fr/cgu)).
