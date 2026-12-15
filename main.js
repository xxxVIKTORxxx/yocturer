import { CONFIG } from './config.js';
import { AvatarController } from './avatar.js';
import { SpeechManager } from './speech.js';
import { LLMClient } from './llm.js';
import { CourseManager } from './courseManager.js';

document.addEventListener('DOMContentLoaded', async () => {
  // 1. Инициализация 3D-аватара
  const avatar = new AvatarController('avatar-container', 'avatar-loader');
  await avatar.init();

  const speakerBadge = document.querySelector('.speaker-badge');
  const raiseHandBtn = document.getElementById('raise-hand-btn');
  const handBtnLabel = document.getElementById('hand-btn-label');

  // 2. Инициализация голоса (TTS + STT)
  const speech = new SpeechManager({
    onWordBoundary: () => avatar.pulseMouth(),
    onSpeechStart: () => {
      avatar.setSpeaking(true);
      speakerBadge?.classList.add('speaking');
    },
    onSpeechEnd: () => {
      avatar.setSpeaking(false);
      speakerBadge?.classList.remove('speaking');
    },
    onListeningStateChange: (isListening) => {
      avatar.setListening(isListening);
      if (isListening) {
        raiseHandBtn.classList.add('listening');
        handBtnLabel.textContent = 'Говорите... (нажмите для стопа)';
      } else {
        raiseHandBtn.classList.remove('listening');
        handBtnLabel.textContent = 'Поднять руку (Говорить)';
      }
    },
    onRecognizedText: (recognizedText) => {
      courseManager.handleStudentInput(recognizedText);
    }
  });

  // 3. Инициализация LLM и UI-коллбэков
  const llm = new LLMClient();

  const chatMessages = document.getElementById('chat-messages');
  const courseTitleDisplay = document.getElementById('course-title-display');
  const stepCounter = document.getElementById('step-counter');
  const syllabusList = document.getElementById('syllabus-list');
  const lessonSlide = document.getElementById('lesson-slide');
  const slideTitle = document.getElementById('slide-title');
  const slideContent = document.getElementById('slide-content');
  const nextStepBtn = document.getElementById('next-step-btn');
  const deepDiveBtn = document.getElementById('deep-dive-btn');


  let thinkingEl = null;

  const uiCallbacks = {
    addMessage(sender, text) {
      const div = document.createElement('div');
      div.className = `msg ${sender}`;
      div.textContent = text;
      chatMessages.appendChild(div);
      chatMessages.scrollTop = chatMessages.scrollHeight;
    },
    clearChat() {
      chatMessages.innerHTML = '';
    },
    setThinking(isThinking) {
      if (isThinking) {
        thinkingEl = document.createElement('div');
        thinkingEl.className = 'msg system';
        thinkingEl.textContent = 'Преподаватель готовит материал...';
        chatMessages.appendChild(thinkingEl);
        chatMessages.scrollTop = chatMessages.scrollHeight;
      } else if (thinkingEl) {
        thinkingEl.remove();
        thinkingEl = null;
      }
    },
    speak(text) {
      speech.speak(text);
    },
    updateCourseHeader(title) {
      courseTitleDisplay.textContent = title;
    },
    renderSyllabus(modules, currentIdx, depthBadge = '') {
      syllabusList.innerHTML = '';
      modules.forEach((mod, idx) => {
        const li = document.createElement('li');
        li.className = mod.status;
        const icon = mod.status === 'completed' ? '✅' : mod.status === 'current' ? '▶️' : '🔒';
        li.textContent = `${icon} ${idx + 1}. ${mod.title}`;
        syllabusList.appendChild(li);
      });
      const stepText = `Модуль ${Math.min(currentIdx + 1, modules.length)}/${modules.length}`;
      stepCounter.textContent = depthBadge ? `${stepText} • ${depthBadge}` : stepText;
    },
    updateDeepDiveButton(label) {
      const labelEl = deepDiveBtn.querySelector('.label');
      if (labelEl && label) {
        labelEl.textContent = label;
      }
    },
    updateSlide(title, content) {
      if (!title && !content) return;
      lessonSlide.classList.remove('hidden');
      slideTitle.textContent = title || '';
      slideContent.textContent = content || '';
    },
    resetBoard() {
      courseTitleDisplay.textContent = 'Индивидуальный урок с ИИ-преподавателем';
      stepCounter.textContent = 'Ожидание темы';
      syllabusList.innerHTML =
        '<li class="empty-hint">Назовите тему урока в чате или голосом, чтобы сформировать программу.</li>';
      lessonSlide.classList.add('hidden');
      deepDiveBtn.classList.add('hidden');
      nextStepBtn.classList.add('hidden');
    },
    showNextButton(visible) {
      deepDiveBtn.classList.toggle('hidden', !visible);
      nextStepBtn.classList.toggle('hidden', !visible);
    },

    openSettings() {
      document.getElementById('settings-modal').classList.remove('hidden');
    }
  };

  const courseManager = new CourseManager(llm, uiCallbacks);

  // 4. Привязка событий кнопок Zoom
  raiseHandBtn.addEventListener('click', () => {
    speech.toggleListening();
  });

  const ttsToggleBtn = document.getElementById('tts-toggle-btn');
  ttsToggleBtn.addEventListener('click', () => {
    const enabled = speech.toggleTTS();
    ttsToggleBtn.classList.toggle('active', enabled);
    ttsToggleBtn.querySelector('.icon').textContent = enabled ? '🔊' : '🔇';
    ttsToggleBtn.querySelector('.label').textContent = enabled ? 'Звук вкл' : 'Звук выкл';
  });

  document.getElementById('replay-btn').addEventListener('click', () => {
    speech.replay();
  });

  nextStepBtn.addEventListener('click', () => {
    courseManager.forceNextStep();
  });

  deepDiveBtn.addEventListener('click', () => {
    courseManager.requestDeepDive();
  });

  document.getElementById('reset-course-btn').addEventListener('click', () => {
    speech.stopSpeaking();
    courseManager.reset();
  });
  

  const toggleBoardBtn = document.getElementById('toggle-board-btn');
  const courseBoard = document.getElementById('course-board');
  toggleBoardBtn.addEventListener('click', () => {
    const isHidden = courseBoard.classList.toggle('hidden');
    toggleBoardBtn.classList.toggle('active', !isHidden);
    // Даем время перестроиться flex-сетке и обновляем пропорции 3D-канваса
    setTimeout(() => avatar.onResize(), 50);
  });

  // 5. Отправка сообщений из правого чата
  const chatForm = document.getElementById('chat-form');
  const chatInput = document.getElementById('chat-input');

  chatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = chatInput.value;
    chatInput.value = '';
    courseManager.handleStudentInput(text);
  });

  chatInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      chatForm.dispatchEvent(new Event('submit'));
    }
  });

  // 6. Модальное окно настроек
  const settingsModal = document.getElementById('settings-modal');
  const apiUrlInput = document.getElementById('api-url-input');
  const apiKeyInput = document.getElementById('api-key-input');
  const modelInput = document.getElementById('model-input');
  const voiceSelect = document.getElementById('voice-select');

  document.getElementById('open-settings-btn').addEventListener('click', () => {
    apiUrlInput.value = llm.apiUrl;
    apiKeyInput.value = llm.apiKey;
    modelInput.value = llm.model;
    settingsModal.classList.remove('hidden');
  });

  document.getElementById('close-settings-btn').addEventListener('click', () => {
    settingsModal.classList.add('hidden');
  });

  document.getElementById('save-settings-btn').addEventListener('click', () => {
    llm.updateSettings({
      apiUrl: apiUrlInput.value,
      apiKey: apiKeyInput.value,
      model: modelInput.value
    });
    if (voiceSelect.value) {
      speech.setVoice(voiceSelect.value);
    }
    settingsModal.classList.add('hidden');
    uiCallbacks.addMessage('system', 'Настройки сохранены.');
  });

  // 7. Запуск приветствия при старте
  uiCallbacks.addMessage('teacher', CONFIG.GREETING_TEXT);
  // Браузеры разрешают автозвук после первого клика по странице; если разрешено — заговорит сразу
  speech.speak(CONFIG.GREETING_TEXT);
});
