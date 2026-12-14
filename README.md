# CryptoTrading Autonomous Desk — Versión 2.1 (Log Completo + Telemetría Integral)

> CryptoTrading Autonomous Desk v2.1 - Full Telemetry & One-Click Log Build (2026-12-14)

Esta versión **2.1** reúne **todos los ficheros completos** de la aplicación (tanto del repositorio público de GitHub Pages `Front-_CryptoTrading` como del repositorio privado del Worker) listos para subir de una sola vez a GitHub.

---

## Novedades y cambios incluidos en la Versión 2.1

1. **Identificación visual clara en la barra superior (`VERSIÓN 2.1 · LOG COMPLETO`):**
   - Añadido distintivo verde visible arriba del todo junto a `CRYPTOTRADING DESK` para confirmar al instante que GitHub Pages está sirviendo la **v2.1**.
2. **Botón de descarga de LOG completo con un clic (`Descargar LOG completo (Worker + Frontend)`):**
   - Genera y descarga un archivo `cryptotrading-v2.1-full-log-<fecha>.json` que combina la telemetría HTTP y de ejecución del worker (`workerTelemetry`) con todas las trazas de red, renderizado y simulación del navegador (`diagLogs`).
3. **Motor de riesgo y protección de capital (`engine.js`):**
   - Mantiene la variable **Capital Aumentado** (techo ascendente que nunca baja con pérdidas).
   - Calcula el **Suelo de Protección (-10 %)** sobre el capital aumentado.
   - Activa automáticamente el **Bot 7 · Modo Tormenta** al perforar el suelo, bloqueando compras reales hasta alcanzar al menos un **60 % de acierto en una ventana móvil de 20 operaciones ficticias**.
4. **Service Worker actualizado (`sw.js` v2.1.0):**
   - Limpia cachés de versiones anteriores (v1.5 / v2.0) y fuerza lectura `no-store` en `state/latest.json` para evitar estados congelados.
5. **Worker con telemetría detallada (`worker/pipeline-worker.js` + `state/worker-full.log`):**
   - Registra tiempos de respuesta HTTP, bytes descargados, pares escaneados/filtrados de DexScreener y resultado de cada ciclo.
6. **Cabecera introductoria en todos los archivos:**
   - Todos los ficheros incluyen un comentario/metadato inicial de v2.1 para que GitHub los detecte como nuevos o modificados sin omitir ninguno.

---

## Estructura completa incluida en este paquete

### 1. Carpeta `repo_publico_Front-_CryptoTrading/` (Subir a `pgop83-cell/Front-_CryptoTrading`)
- `index.html` — Interfaz completa v2.1 con distintivo de versión arriba del todo y botones de descarga de log.
- `styles.css` — Hoja de estilos oscura tipo terminal multiagente.
- `engine.js` — Motor de reglas (capital aumentado, suelo -10 %, Bot 7 Tormenta).
- `app.js` — Controlador frontend, gráfica de capital, conexión a GitHub Actions y descarga del log completo.
- `manifest.json` — Manifiesto PWA v2.1.0.
- `sw.js` — Service Worker v2.1.0 sin caché en `state/latest.json`.
- `icons/icon.svg` — Icono vectorial PWA con marca v2.1.
- `state/latest.json` — Estado inicial limpio v2.1.
- `README.md` — Documentación de la versión 2.1.

### 2. Carpeta `repo_privado_worker/` (Subir a `pgop83-cell/CryptoTrading`)
- `.github/workflows/worker-pipeline.yml` — Workflow de GitHub Actions que ejecuta el worker y sincroniza `state/latest.json` con el repositorio público usando `PUBLIC_REPO_TOKEN`.
- `worker/pipeline-worker.js` — Script Node.js que consulta DexScreener real y genera `workerTelemetry`.
- `state/latest.json` — Estado inicial sincronizado v2.1.
- `state/worker-full.log` — Registro histórico acumulado de ejecuciones del worker.
- `README.md` — Documentación de la versión 2.1.

---

## Nota importante sobre `PUBLIC_REPO_TOKEN`
Para que el paso *Sync state/latest.json to public PWA repo* del workflow no devuelva error `403`, asegúrate de que el secret `PUBLIC_REPO_TOKEN` en el repositorio privado sea un **Fine-grained Personal Access Token** con permiso **Contents: Read and write** sobre `pgop83-cell/Front-_CryptoTrading`.
