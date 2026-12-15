import { CONFIG } from './config.js';

export class LLMClient {
  constructor() {
    this.apiUrl = localStorage.getItem('tutor_api_url') || CONFIG.DEFAULT_API_URL;
    this.apiKey = localStorage.getItem('tutor_api_key') || '';
    this.model = localStorage.getItem('tutor_model') || CONFIG.DEFAULT_MODEL;
  }

  updateSettings({ apiUrl, apiKey, model }) {
    if (apiUrl) {
      this.apiUrl = apiUrl.trim();
      localStorage.setItem('tutor_api_url', this.apiUrl);
    }
    if (apiKey !== undefined) {
      this.apiKey = apiKey.trim();
      localStorage.setItem('tutor_api_key', this.apiKey);
    }
    if (model) {
      this.model = model.trim();
      localStorage.setItem('tutor_model', this.model);
    }
  }

  hasApiKey() {
    return Boolean(this.apiKey && this.apiKey.length > 5);
  }
  hasApiKey() {
  if (this.apiUrl.startsWith('/')) return true;
  return Boolean(this.apiKey && this.apiKey.length > 5);
  }

  async sendChat(messages) {
    if (!this.hasApiKey()) {
      throw new Error('NO_API_KEY');
    }

    const response = await fetch(this.apiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`
      },
      body: JSON.stringify({
        model: this.model,
        messages,
        temperature: 0.5
      })
    });


    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`API Error (${response.status}): ${errText}`);
    }

    const data = await response.json();
    const rawContent = data.choices?.[0]?.message?.content || '';
    return this.parseJsonResponse(rawContent);
  }

  parseJsonResponse(rawText) {
    try {
      // Убираем возможные markdown-блоки ```json ... ```
      const cleaned = rawText
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/```\s*$/i, '')
        .trim();

      // Ищем границы JSON-объекта на случай, если модель добавила текст до/после
      const firstBrace = cleaned.indexOf('{');
      const lastBrace = cleaned.lastIndexOf('}');
      if (firstBrace !== -1 && lastBrace !== -1) {
        return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
      }
      return JSON.parse(cleaned);
    } catch (e) {
      console.warn('Не удалось распарсить JSON от LLM, возвращаем как речь:', rawText);
      return {
        move_to_next_module: false,
        course_completed: false,
        speech: rawText
      };
    }
  }
}
