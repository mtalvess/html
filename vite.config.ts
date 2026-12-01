import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * O pacote @mediapipe/tasks-vision 1.2.3 traz um coletor de estatísticas de uso que
 * faz POST para um servidor do Google a cada 60 s. Este projeto exige zero telemetria,
 * então o endereço é trocado por um destino inválido local: a primeira tentativa falha
 * dentro do navegador e o próprio coletor desliga seu temporizador. A CSP
 * (connect-src 'self') é uma segunda barreira, independente desta.
 */
const TELEMETRY_URL = 'https://odml.pa.googleapis.com/v1/log';
function stripMediapipeTelemetry(): Plugin {
  return {
    name: 'strip-mediapipe-telemetry',
    enforce: 'pre',
    transform(code, id) {
      if (!id.includes('tasks-vision') || !code.includes(TELEMETRY_URL)) return null;
      return { code: code.split(TELEMETRY_URL).join('data:,telemetria-desativada'), map: null };
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [stripMediapipeTelemetry(), react()],
  optimizeDeps: { exclude: ['@mediapipe/tasks-vision'] },
  build: { target: 'es2022', chunkSizeWarningLimit: 900, sourcemap: false },
  server: { host: '127.0.0.1', port: 5173 },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
} as any);
