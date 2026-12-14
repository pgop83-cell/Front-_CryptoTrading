const VAULT_STORAGE_KEY = "cryptotrading_fase8_vault_v1";
const PBKDF2_ITERATIONS = 250000;

function bytesToB64(bytes) {
  let bin = "";
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
  return btoa(bin);
}

function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function deriveAesKey(operatorUser, passphrase, saltBytes) {
  const enc = new TextEncoder();
  const material = `${operatorUser.trim()}:${passphrase}`;
  const baseKey = await crypto.subtle.importKey(
    "raw",
    enc.encode(material),
    "PBKDF2",
    false,
    ["deriveKey"]
  );
  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: saltBytes,
      iterations: PBKDF2_ITERATIONS,
      hash: "SHA-256"
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

const VaultEngine = {
  hasStoredVault() {
    return Boolean(localStorage.getItem(VAULT_STORAGE_KEY));
  },

  getStoredMeta() {
    const raw = localStorage.getItem(VAULT_STORAGE_KEY);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      return {
        operatorUser: parsed.operatorUser || "",
        config: parsed.config || {
          owner: "pgop83-cell",
          repo: "CryptoTrading",
          workflow: "worker-pipeline.yml",
          branch: "main"
        },
        updatedAt: parsed.updatedAt || null
      };
    } catch {
      return null;
    }
  },

  async saveEncryptedVault({ operatorUser, passphrase, token, config }) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveAesKey(operatorUser, passphrase, salt);
    const enc = new TextEncoder();
    const cipherBuf = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      key,
      enc.encode(token.trim())
    );

    const payload = {
      v: 8,
      kdf: "PBKDF2-SHA256",
      iterations: PBKDF2_ITERATIONS,
      cipher: "AES-256-GCM",
      operatorUser: (operatorUser || "operador").trim(),
      salt: bytesToB64(salt),
      iv: bytesToB64(iv),
      ciphertext: bytesToB64(cipherBuf),
      config: {
        owner: (config.owner || "pgop83-cell").trim(),
        repo: (config.repo || "CryptoTrading").trim(),
        workflow: (config.workflow || "worker-pipeline.yml").trim(),
        branch: (config.branch || "main").trim()
      },
      updatedAt: new Date().toISOString()
    };

    localStorage.setItem(VAULT_STORAGE_KEY, JSON.stringify(payload));
    return payload;
  },

  async unlockVault(operatorUser, passphrase) {
    const raw = localStorage.getItem(VAULT_STORAGE_KEY);
    if (!raw) throw new Error("No hay bóveda cifrada guardada en este navegador.");
    const parsed = JSON.parse(raw);

    if (parsed.operatorUser && operatorUser.trim() && operatorUser.trim() !== parsed.operatorUser) {
      throw new Error("El usuario operador no coincide con la bóveda guardada.");
    }

    const salt = b64ToBytes(parsed.salt);
    const iv = b64ToBytes(parsed.iv);
    const ct = b64ToBytes(parsed.ciphertext);
    const key = await deriveAesKey(parsed.operatorUser || operatorUser, passphrase, salt);

    try {
      const plainBuf = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
      const token = new TextDecoder().decode(plainBuf);
      return {
        token,
        operatorUser: parsed.operatorUser,
        config: parsed.config
      };
    } catch {
      throw new Error("Clave maestra incorrecta o datos cifrados alterados.");
    }
  },

  wipeStoredVault() {
    localStorage.removeItem(VAULT_STORAGE_KEY);
  }
};

const GitHubWorkerClient = {
  headers(token) {
    const h = {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28"
    };
    if (token) h.Authorization = `Bearer ${token}`;
    return h;
  },

  async dispatchWorkflow({ token, owner, repo, workflow, ref, cycles, mode }) {
    if (!token) throw new Error("Introduce tu token en Conexión / Bóveda para arrancar el worker.");
    const url = `https://api.github.com/repos/${owner}/${repo}/actions/workflows/${workflow}/dispatches`;
    const res = await fetch(url, {
      method: "POST",
      headers: { ...this.headers(token), "Content-Type": "application/json" },
      body: JSON.stringify({
        ref: ref || "main",
        inputs: {
          cycles: String(cycles || 1),
          mode: "PAPER"
        }
      })
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Error al arrancar workflow (${res.status}): ${errText}`);
    }
    return true;
  },

  async cancelActiveRuns({ token, owner, repo, workflow }) {
    if (!token) throw new Error("Introduce tu token en Conexión / Bóveda para parar ejecuciones.");
    const listUrl = `https://api.github.com/repos/${owner}/${repo}/actions/workflows/${workflow}/runs?status=in_progress`;
    const res = await fetch(listUrl, { headers: this.headers(token) });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Error consultando runs activos (${res.status}): ${errText}`);
    }
    const data = await res.json();
    const runs = data.workflow_runs || [];
    let cancelled = 0;
    for (const r of runs) {
      const cancelUrl = `https://api.github.com/repos/${owner}/${repo}/actions/runs/${r.id}/cancel`;
      const cRes = await fetch(cancelUrl, { method: "POST", headers: this.headers(token) });
      if (cRes.ok || cRes.status === 202) cancelled++;
    }
    return { totalActive: runs.length, cancelled };
  },

  async fetchRecentRuns({ token, owner, repo, workflow }) {
    const url = `https://api.github.com/repos/${owner}/${repo}/actions/workflows/${workflow}/runs?per_page=5`;
    const res = await fetch(url, { headers: this.headers(token) });
    if (!res.ok) return [];
    const data = await res.json();
    return data.workflow_runs || [];
  },

  async readLatestState({ token, owner, repo, branch }) {
    const path = "state/latest.json";
    if (token) {
      const apiUrl = `https://api.github.com/repos/${owner}/${repo}/contents/${path}?ref=${encodeURIComponent(branch || "main")}`;
      const res = await fetch(apiUrl, { headers: this.headers(token) });
      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Error leyendo ${path} (${res.status}): ${errText}`);
      }
      const json = await res.json();
      const decoded = atob(json.content.replace(/\n/g, ""));
      const bytes = new Uint8Array(decoded.length);
      for (let i = 0; i < decoded.length; i++) bytes[i] = decoded.charCodeAt(i);
      return JSON.parse(new TextDecoder().decode(bytes));
    }

    const rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${branch || "main"}/${path}?t=${Date.now()}`;
    const res = await fetch(rawUrl);
    if (!res.ok) {
      throw new Error(`No se pudo leer ${path} sin token (${res.status}). Desbloquea con tu token si el repo es privado.`);
    }
    return res.json();
  }
};
