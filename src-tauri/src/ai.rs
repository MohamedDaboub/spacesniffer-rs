//! Pont vers un modèle de langage, local ou distant.
//!
//! **Pourquoi la requête part de Rust et non du navigateur** — la clé et tous
//! les réglages vivent bien dans le frontend (panneau Assistant, `localStorage`),
//! mais l'appel HTTP lui-même est relayé ici pour trois raisons concrètes :
//!
//! - Ollama ne renvoie aucun en-tête CORS pour l'origine `tauri://localhost` :
//!   un `fetch` depuis la webview échoue tant qu'on n'a pas bricolé la variable
//!   `OLLAMA_ORIGINS` de l'utilisateur. Depuis Rust, ça marche du premier coup.
//! - La CSP de l'application reste stricte (`connect-src` limité à l'IPC) au
//!   lieu de devoir autoriser `https:` en grand.
//! - Les erreurs réseau deviennent des messages lisibles plutôt que des
//!   « Failed to fetch » opaques.

use serde::Deserialize;
use serde_json::{json, Value};
use std::time::Duration;

/// Requête telle que la construit le frontend.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiRequest {
    /// `ollama` | `openwebui` | `gemini` | `deepseek` | `anthropic` | `openai`
    pub provider: String,
    pub base_url: String,
    pub model: String,
    #[serde(default)]
    pub api_key: String,
    pub system: String,
    pub prompt: String,
    #[serde(default)]
    pub max_tokens: Option<u32>,
}

fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        // Un modèle local sur CPU peut mettre une minute à répondre.
        .timeout(Duration::from_secs(180))
        .connect_timeout(Duration::from_secs(8))
        .build()
        .map_err(|e| format!("Client HTTP indisponible : {e}"))
}

fn trim_url(url: &str) -> &str {
    url.trim().trim_end_matches('/')
}

/// Fournisseurs pour lesquels une clé est indispensable.
///
/// Ollama et les serveurs « compatibles OpenAI » en sont absents à dessein :
/// Ollama en local n'authentifie rien, mais **derrière un proxy** (Nginx,
/// Caddy, Cloudflare Access) ou exposé par Open WebUI, il attend un jeton
/// `Bearer`. La clé y est donc facultative et envoyée seulement si elle est
/// renseignée — même chose pour LM Studio, vLLM ou llama.cpp en local.
const KEY_REQUIRED: &[&str] = &["gemini", "deepseek", "anthropic", "openwebui"];

/// En-tête `Authorization` seulement si une clé a été saisie.
fn optional_bearer(api_key: &str) -> Vec<(&'static str, String)> {
    if api_key.trim().is_empty() {
        Vec::new()
    } else {
        vec![("authorization", format!("Bearer {}", api_key.trim()))]
    }
}

/// Gemini nomme ses modèles `models/gemini-2.5-flash` dans les listings mais
/// attend `gemini-2.5-flash` dans l'URL. On accepte les deux écritures.
fn bare_model(model: &str) -> &str {
    model.trim().trim_start_matches("models/")
}

/// Traduit les échecs réseau en conseils utilisables.
fn net_error(provider: &str, base: &str, e: reqwest::Error) -> String {
    if e.is_connect() || e.is_timeout() {
        if provider == "ollama" {
            return format!(
                "Impossible de joindre Ollama sur {base}. Vérifiez qu'il tourne (« ollama serve ») et que le modèle est téléchargé (« ollama pull <modèle> »)."
            );
        }
        if provider == "openwebui" {
            return format!(
                "Impossible de joindre Open WebUI sur {base}. Vérifiez l'adresse du serveur (port 3000 par défaut) et qu'il est accessible depuis cette machine."
            );
        }
        return format!("Impossible de joindre {base} — connexion refusée ou expirée.");
    }
    format!("Erreur réseau : {e}")
}

/// Transforme une réponse HTTP en erreur parlante.
async fn check_status(provider: &str, res: reqwest::Response) -> Result<Value, String> {
    let status = res.status();
    let body = res.text().await.unwrap_or_default();
    if status.is_success() {
        return serde_json::from_str(&body)
            .map_err(|e| format!("Réponse illisible du fournisseur : {e}"));
    }
    // Les API renvoient en général {"error": {"message": "..."}} ou {"error": "..."}.
    let detail = serde_json::from_str::<Value>(&body)
        .ok()
        .and_then(|v| {
            v.pointer("/error/message")
                .or_else(|| v.pointer("/error"))
                .or_else(|| v.pointer("/message"))
                .and_then(|m| m.as_str().map(str::to_owned))
        })
        .unwrap_or_else(|| body.chars().take(300).collect());

    Err(match status.as_u16() {
        401 | 403 => format!("Clé API refusée ({status}). {detail}"),
        404 => format!(
            "Modèle ou point d'entrée introuvable ({status}). Vérifiez le nom du modèle. {detail}"
        ),
        429 => format!("Quota atteint chez {provider} ({status}). {detail}"),
        _ => format!("{provider} a répondu {status} : {detail}"),
    })
}

/// Envoie la question et renvoie le texte brut de la réponse.
pub async fn ask(req: AiRequest) -> Result<String, String> {
    let base = trim_url(&req.base_url).to_string();
    let max_tokens = req.max_tokens.unwrap_or(700);
    let http = client()?;

    let (url, body, headers): (String, Value, Vec<(&str, String)>) = match req.provider.as_str() {
        "ollama" => (
            format!("{base}/api/chat"),
            json!({
                "model": req.model,
                "stream": false,
                "options": { "temperature": 0.2, "num_predict": max_tokens },
                "messages": [
                    { "role": "system", "content": req.system },
                    { "role": "user", "content": req.prompt }
                ]
            }),
            optional_bearer(&req.api_key),
        ),
        "anthropic" => (
            format!("{base}/v1/messages"),
            json!({
                "model": req.model,
                "max_tokens": max_tokens,
                "temperature": 0.2,
                "system": req.system,
                "messages": [{ "role": "user", "content": req.prompt }]
            }),
            vec![
                ("x-api-key", req.api_key.clone()),
                ("anthropic-version", "2023-06-01".into()),
            ],
        ),
        // Gemini : la clé passe par l'en-tête `x-goog-api-key` et non par le
        // paramètre `?key=` — une clé dans une URL finit dans les journaux du
        // proxy et dans l'historique de n'importe quel intermédiaire.
        "gemini" => (
            format!(
                "{base}/v1beta/models/{}:generateContent",
                bare_model(&req.model)
            ),
            json!({
                "systemInstruction": { "parts": [{ "text": req.system }] },
                "contents": [{ "role": "user", "parts": [{ "text": req.prompt }] }],
                "generationConfig": { "temperature": 0.2, "maxOutputTokens": max_tokens }
            }),
            vec![("x-goog-api-key", req.api_key.clone())],
        ),
        // DeepSeek expose une API strictement compatible OpenAI. Open WebUI
        // aussi, mais sous `/api/…` au lieu de `/v1/…` : c'est le point d'entrée
        // que sert son proxy, avec la clé personnelle de l'utilisateur
        // (Paramètres > Compte > Clés API) comme jeton `Bearer`.
        "openai" | "deepseek" | "openwebui" => (
            if req.provider == "openwebui" {
                format!("{base}/api/chat/completions")
            } else {
                format!("{base}/v1/chat/completions")
            },
            json!({
                "model": req.model,
                "max_tokens": max_tokens,
                "temperature": 0.2,
                "messages": [
                    { "role": "system", "content": req.system },
                    { "role": "user", "content": req.prompt }
                ]
            }),
            optional_bearer(&req.api_key),
        ),
        other => return Err(format!("Fournisseur inconnu : {other}")),
    };

    if KEY_REQUIRED.contains(&req.provider.as_str()) && req.api_key.trim().is_empty() {
        return Err("Aucune clé API renseignée pour ce fournisseur.".into());
    }

    let mut call = http.post(&url).json(&body);
    for (k, v) in headers {
        call = call.header(k, v);
    }
    let res = call
        .send()
        .await
        .map_err(|e| net_error(&req.provider, &base, e))?;
    let value = check_status(&req.provider, res).await?;

    // Chaque fournisseur range le texte à un endroit différent.
    let text = value
        .pointer("/message/content") // ollama
        .and_then(Value::as_str)
        .map(str::to_owned)
        .or_else(|| {
            value
                .pointer("/content/0/text") // anthropic
                .and_then(Value::as_str)
                .map(str::to_owned)
        })
        .or_else(|| {
            value
                .pointer("/choices/0/message/content") // openai, deepseek
                .and_then(Value::as_str)
                .map(str::to_owned)
        })
        .or_else(|| {
            // Gemini découpe parfois sa réponse en plusieurs `parts`.
            value
                .pointer("/candidates/0/content/parts")
                .and_then(Value::as_array)
                .map(|parts| {
                    parts
                        .iter()
                        .filter_map(|p| p.get("text").and_then(Value::as_str))
                        .collect::<Vec<_>>()
                        .join("")
                })
                .filter(|s| !s.is_empty())
        })
        .ok_or_else(|| {
            // Un blocage de sécurité Gemini renvoie 200 avec un corps sans texte :
            // sans ce détail, l'utilisateur ne voit qu'un échec inexpliqué.
            match value
                .pointer("/promptFeedback/blockReason")
                .and_then(Value::as_str)
            {
                Some(r) => format!("Le fournisseur a bloqué la requête (motif : {r})."),
                None => "Réponse du modèle vide ou dans un format inattendu.".to_string(),
            }
        })?;

    Ok(text)
}

/// Liste les modèles disponibles — sert à peupler le sélecteur des réglages.
pub async fn list_models(
    provider: String,
    base_url: String,
    api_key: String,
) -> Result<Vec<String>, String> {
    let base = trim_url(&base_url).to_string();
    let http = client()?;

    match provider.as_str() {
        "ollama" => {
            let mut call = http.get(format!("{base}/api/tags"));
            for (k, v) in optional_bearer(&api_key) {
                call = call.header(k, v);
            }
            let res = call
                .send()
                .await
                .map_err(|e| net_error("ollama", &base, e))?;
            let value = check_status("ollama", res).await?;
            let mut models: Vec<String> = value["models"]
                .as_array()
                .map(|a| {
                    a.iter()
                        .filter_map(|m| m["name"].as_str().map(str::to_owned))
                        .collect()
                })
                .unwrap_or_default();
            models.sort();
            if models.is_empty() {
                return Err(
                    "Ollama répond mais n'a aucun modèle installé. Lancez par exemple « ollama pull llama3.2 »."
                        .into(),
                );
            }
            Ok(models)
        }
        "gemini" => {
            let res = http
                .get(format!("{base}/v1beta/models?pageSize=200"))
                .header("x-goog-api-key", api_key)
                .send()
                .await
                .map_err(|e| net_error("gemini", &base, e))?;
            let value = check_status("gemini", res).await?;
            let mut models: Vec<String> = value["models"]
                .as_array()
                .map(|a| {
                    a.iter()
                        // Seuls les modèles capables de `generateContent` nous servent.
                        .filter(|m| {
                            m["supportedGenerationMethods"]
                                .as_array()
                                .map(|v| v.iter().any(|s| s == "generateContent"))
                                .unwrap_or(true)
                        })
                        .filter_map(|m| m["name"].as_str().map(|n| bare_model(n).to_owned()))
                        .collect()
                })
                .unwrap_or_default();
            models.sort();
            Ok(models)
        }
        // Open WebUI publie sa liste sous `/api/models` — la même charge utile
        // que l'API OpenAI, mais elle agrège tous les modèles servis par
        // l'instance (Ollama local, OpenAI relayé, moteurs personnalisés).
        "openai" | "deepseek" | "openwebui" => {
            let url = if provider == "openwebui" {
                format!("{base}/api/models")
            } else {
                format!("{base}/v1/models")
            };
            let mut call = http.get(url);
            for (k, v) in optional_bearer(&api_key) {
                call = call.header(k, v);
            }
            let res = call
                .send()
                .await
                .map_err(|e| net_error(&provider, &base, e))?;
            let value = check_status(&provider, res).await?;
            let mut models: Vec<String> = value["data"]
                .as_array()
                .map(|a| {
                    a.iter()
                        .filter_map(|m| m["id"].as_str().map(str::to_owned))
                        .collect()
                })
                .unwrap_or_default();
            models.sort();
            Ok(models)
        }
        "anthropic" => {
            let res = http
                .get(format!("{base}/v1/models?limit=50"))
                .header("x-api-key", api_key)
                .header("anthropic-version", "2023-06-01")
                .send()
                .await
                .map_err(|e| net_error("anthropic", &base, e))?;
            let value = check_status("anthropic", res).await?;
            Ok(value["data"]
                .as_array()
                .map(|a| {
                    a.iter()
                        .filter_map(|m| m["id"].as_str().map(str::to_owned))
                        .collect()
                })
                .unwrap_or_default())
        }
        other => Err(format!("Fournisseur inconnu : {other}")),
    }
}
