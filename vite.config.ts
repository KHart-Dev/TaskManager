import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// GitHub Pages ではサブパス配信になるため、ワークフロー側で
// VITE_BASE=/TaskManager/app/ のように指定する。
// 未指定時は '/'（Tauri ビルド・ローカル開発に影響しない）。
export default defineConfig(({ mode }) => ({
  plugins: [react()],
  base: loadEnv(mode, '.', '').VITE_BASE ?? '/',
}));
