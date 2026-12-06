import { invoke } from '@tauri-apps/api/core';
import type { DecompositionItem } from './store';

export type Provider = 'openai' | 'anthropic' | 'ollama';
export type ProviderSettings = { provider: Provider; model: string; endpoint: string };
export type PublicAiSettings = { settings: ProviderSettings; hasKey: boolean };
export type TaskPrompt = { title: string; description: string; instructions: string };

export const providerLabels = { openai: 'OpenAI', anthropic: 'Anthropic', ollama: 'Ollama (Local)' };
export const endpoints = {
  openai: 'https://api.openai.com/v1/chat/completions',
  anthropic: 'https://api.anthropic.com/v1/messages',
  ollama: 'http://127.0.0.1:11434/v1/chat/completions',
};

export const readAiSettings = () => invoke<PublicAiSettings | null>('ai_settings');
export const saveAiSettings = (settings: ProviderSettings, apiKey: string) =>
  invoke<PublicAiSettings>('save_ai_settings', { settings, apiKey });
export const clearAiSettings = () => invoke<void>('clear_ai_settings');
export const testAiConnection = (settings: ProviderSettings) =>
  invoke<null>('ai_request', { settings, request: { kind: 'test' } });
export const requestSubtasks = (settings: ProviderSettings, prompt: TaskPrompt) =>
  invoke<DecompositionItem[]>('ai_request', { settings, request: { kind: 'decompose', ...prompt } });
