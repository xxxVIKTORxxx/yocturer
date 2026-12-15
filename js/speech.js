import { CONFIG } from './config.js';

export class SpeechManager {
  constructor({ onWordBoundary, onSpeechStart, onSpeechEnd, onRecognizedText, onListeningStateChange }) {
    this.synth = window.speechSynthesis;
    this.voices = [];
    this.selectedVoiceURI = localStorage.getItem('tutor_voice_uri') || '';
    this.ttsEnabled = true;
    this.lastSpokenText = '';

    // Коллбэки для связи с аватаром и UI
    this.onWordBoundary = onWordBoundary || (() => {});
    this.onSpeechStart = onSpeechStart || (() => {});
    this.onSpeechEnd = onSpeechEnd || (() => {});
    this.onRecognizedText = onRecognizedText || (() => {});
    this.onListeningStateChange = onListeningStateChange || (() => {});

    // Инициализация голосов TTS
    this.loadVoices();
    if (this.synth.onvoiceschanged !== undefined) {
      this.synth.onvoiceschanged = () => this.loadVoices();
    }

    // Инициализация STT (распознавание речи)
    this.recognition = null;
    this.isListening = false;
    this.initRecognition();
  }

  loadVoices() {
    const allVoices = this.synth.getVoices();
    if (!allVoices.length) return;

    // Берем русские голоса (или все, если русских нет)
    const ruVoices = allVoices.filter((v) => v.lang.toLowerCase().includes('ru'));
    this.voices = ruVoices.length ? ruVoices : allVoices;

    // Если голос еще не выбран вручную, ищем предпочтительный мужской
    if (!this.selectedVoiceURI) {
      for (const preferredName of CONFIG.PREFERRED_MALE_VOICES) {
        const found = this.voices.find((v) =>
          v.name.toLowerCase().includes(preferredName.toLowerCase())
        );
        if (found) {
          this.selectedVoiceURI = found.voiceURI;
          break;
        }
      }
      if (!this.selectedVoiceURI && this.voices.length) {
        this.selectedVoiceURI = this.voices[0].voiceURI;
      }
    }

    this.populateVoiceSelect();
  }

  populateVoiceSelect() {
    const select = document.getElementById('voice-select');
    if (!select) return;
    select.innerHTML = '';

    this.voices.forEach((voice) => {
      const option = document.createElement('option');
      option.value = voice.voiceURI;
      option.textContent = `${voice.name} (${voice.lang})`;
      if (voice.voiceURI === this.selectedVoiceURI) {
        option.selected = true;
      }
      select.appendChild(option);
    });
  }

  setVoice(voiceURI) {
    this.selectedVoiceURI = voiceURI;
    localStorage.setItem('tutor_voice_uri', voiceURI);
  }

  toggleTTS() {
    this.ttsEnabled = !this.ttsEnabled;
    if (!this.ttsEnabled) {
      this.stopSpeaking();
    }
    return this.ttsEnabled;
  }

  stopSpeaking() {
    if (this.synth.speaking) {
      this.synth.cancel();
    }
    this.onSpeechEnd();
  }

  speak(text) {
    this.lastSpokenText = text;
    if (!this.ttsEnabled || !text) return;

    this.stopSpeaking();

    // Очищаем текст от возможных остатков markdown-символов
    const cleanText = text.replace(/[*#`_~]/g, '');
    const utterance = new SpeechSynthesisUtterance(cleanText);

    const voice = this.voices.find((v) => v.voiceURI === this.selectedVoiceURI);
    if (voice) {
      utterance.voice = voice;
    }
    utterance.lang = 'ru-RU';
    utterance.rate = 1.02;
    utterance.pitch = 0.96; // Чуть более глубокий тембр для мужского голоса

    utterance.onstart = () => this.onSpeechStart();
    utterance.onboundary = () => this.onWordBoundary();
    utterance.onend = () => this.onSpeechEnd();
    utterance.onerror = () => this.onSpeechEnd();

    this.synth.speak(utterance);
  }

  replay() {
    if (this.lastSpokenText) {
      this.speak(this.lastSpokenText);
    }
  }

  initRecognition() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      console.warn('Web Speech API (STT) не поддерживается в этом браузере.');
      return;
    }

    this.recognition = new SpeechRecognition();
    this.recognition.lang = 'ru-RU';
    this.recognition.interimResults = false;
    this.recognition.maxAlternatives = 1;

    this.recognition.onstart = () => {
      this.isListening = true;
      this.stopSpeaking(); // Преподаватель замолкает, когда ученик поднимает руку
      this.onListeningStateChange(true);
    };

    this.recognition.onresult = (event) => {
      const transcript = event.results[0][0].transcript;
      if (transcript && transcript.trim()) {
        this.onRecognizedText(transcript.trim());
      }
    };

    this.recognition.onerror = (event) => {
      console.warn('Ошибка распознавания речи:', event.error);
      this.isListening = false;
      this.onListeningStateChange(false);
    };

    this.recognition.onend = () => {
      this.isListening = false;
      this.onListeningStateChange(false);
    };
  }

  toggleListening() {
    if (!this.recognition) {
      alert('Ваш браузер не поддерживает голосовой ввод. Используйте Google Chrome или текстовый чат справа.');
      return;
    }

    if (this.isListening) {
      this.recognition.stop();
    } else {
      this.recognition.start();
    }
  }
}

