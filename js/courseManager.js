import { CONFIG } from './config.js';

export class CourseManager {
  constructor(llmClient, uiCallbacks) {
    this.llm = llmClient;
    this.ui = uiCallbacks;

    this.state = 'ONBOARDING'; // ONBOARDING | TEACHING | COMPLETED
    this.courseTitle = '';
    this.modules = [];
    this.currentModuleIndex = 0;
    this.moduleDepth = 0; // 0..5 (Дошкольник -> Волшебник)
    this.history = [];
  }

  getDepthConfig() {
    const levels = CONFIG.DEPTH_LEVELS;
    const idx = Math.min(this.moduleDepth, levels.length - 1);
    return levels[idx];
  }

  reset() {
    this.state = 'ONBOARDING';
    this.courseTitle = '';
    this.modules = [];
    this.currentModuleIndex = 0;
    this.moduleDepth = 0;
    this.history = [];

    this.ui.resetBoard();
    this.ui.clearChat();
    this.ui.addMessage('teacher', CONFIG.GREETING_TEXT);
    this.ui.speak(CONFIG.GREETING_TEXT);
  }

  async handleStudentInput(text, options = {}) {
    if (!text.trim()) return;

    const displayMessage = options.displayText || text;
    this.ui.addMessage('student', displayMessage);
    this.ui.setThinking(true);

    try {
      if (this.state === 'ONBOARDING') {
        await this.generateSyllabusAndStart(text);
      } else {
        await this.processLessonTurn(text, options);
      }
    } catch (error) {
      console.error(error);
      if (error.message === 'NO_API_KEY') {
        const msg =
          'Чтобы я мог составить персональный курс, укажи API-ключ в настройках (кнопка ⚙️ сверху).';
        this.ui.addMessage('system', msg);
        this.ui.speak('Пожалуйста, укажи API-ключ в настройках сверху, и мы сразу начнем урок.');
        this.ui.openSettings();
      } else {
        this.ui.addMessage('system', `Ошибка связи с ИИ: ${error.message}`);
      }
    } finally {
      this.ui.setThinking(false);
    }
  }

  async generateSyllabusAndStart(topicRequest) {
    const messages = [
      { role: 'system', content: CONFIG.SYLLABUS_SYSTEM_PROMPT },
      { role: 'user', content: `Запрос ученика: ${topicRequest}` }
    ];

    const result = await this.llm.sendChat(messages);

    this.courseTitle = result.course_title || topicRequest;
    this.modules = (result.modules || []).map((m, idx) => ({
      id: m.id || idx + 1,
      title: m.title,
      status: idx === 0 ? 'current' : 'locked'
    }));
    this.currentModuleIndex = 0;
    this.moduleDepth = 0;
    this.state = 'TEACHING';

    this.history = [
      { role: 'user', content: `Хочу изучить: ${topicRequest}` },
      { role: 'assistant', content: result.speech }
    ];

    const depthCfg = this.getDepthConfig();
    this.ui.updateCourseHeader(this.courseTitle);
    this.ui.renderSyllabus(this.modules, this.currentModuleIndex, depthCfg.badge);
    this.ui.updateSlide(result.slide_title, result.slide_content);
    this.ui.updateDeepDiveButton(depthCfg.nextBtnLabel);
    this.ui.showNextButton(true);

    const speechText = result.speech || 'Отличная тема! Я набросал план курса на доске. Давай начнем с самого простого.';
    this.ui.addMessage('teacher', speechText);
    this.ui.speak(speechText);
  }

  async processLessonTurn(studentMessage, options = {}) {
    const currentModule = this.modules[this.currentModuleIndex];
    const nextModule = this.modules[this.currentModuleIndex + 1];
    const depthCfg = this.getDepthConfig();

    const contextPrompt = `${CONFIG.LESSON_SYSTEM_PROMPT}

ТЕКУЩИЙ КОНТЕКСТ УРОКА:
- Курс: "${this.courseTitle}"
- Текущий модуль (${this.currentModuleIndex + 1} из ${this.modules.length}): "${currentModule?.title || ''}"
- Следующий модуль: "${nextModule ? nextModule.title : 'НЕТ (это последний модуль)'}"
- ТЕКУЩИЙ УРОВЕНЬ ГЛУБИНЫ: ${depthCfg.badge}
- ИНСТРУКЦИЯ ДЛЯ ЭТОГО УРОВНЯ: ${depthCfg.instruction}`;

    this.history.push({ role: 'user', content: studentMessage });

    const recentHistory = this.history.slice(-10);
    const messages = [{ role: 'system', content: contextPrompt }, ...recentHistory];

    const result = await this.llm.sendChat(messages);
    this.history.push({ role: 'assistant', content: result.speech });

    // Если переходим к следующему модулю — сбрасываем глубину обратно на Уровень 0 (Дошкольник)
    if (result.move_to_next_module && !options.stayOnModule) {
      if (this.modules[this.currentModuleIndex]) {
        this.modules[this.currentModuleIndex].status = 'completed';
      }

      if (this.currentModuleIndex + 1 < this.modules.length) {
        this.currentModuleIndex += 1;
        this.modules[this.currentModuleIndex].status = 'current';
        this.moduleDepth = 0;
      } else {
        this.state = 'COMPLETED';
        this.ui.showNextButton(false);
      }
    }

    if (result.course_completed) {
      this.modules.forEach((m) => (m.status = 'completed'));
      this.state = 'COMPLETED';
      this.ui.showNextButton(false);
    }

    const updatedDepthCfg = this.getDepthConfig();
    this.ui.renderSyllabus(this.modules, this.currentModuleIndex, updatedDepthCfg.badge);
    this.ui.updateDeepDiveButton(updatedDepthCfg.nextBtnLabel);

    if (result.slide_title || result.slide_content) {
      this.ui.updateSlide(result.slide_title, result.slide_content);
    }

    const speechText = result.speech || 'Продолжаем! Нажми кнопку углубления или задай свой вопрос.';
    this.ui.addMessage('teacher', speechText);
    this.ui.speak(speechText);
  }

  async requestDeepDive() {
    if (this.state !== 'TEACHING') return;
    this.moduleDepth += 1;
    const depthCfg = this.getDepthConfig();

    await this.handleStudentInput(
      `Переключи объяснение текущего модуля на уровень: ${depthCfg.badge}. Строго следуй инструкции этого уровня и не переходи к следующему модулю.`,
      {
        stayOnModule: true,
        displayText: `🔍 Копаем глубже -> Уровень: ${depthCfg.badge}`
      }
    );
  }

  async forceNextStep() {
    if (this.state !== 'TEACHING') return;
    this.moduleDepth = 0;
    const startDepth = this.getDepthConfig();

    await this.handleStudentInput(
      `Переходим к следующему модулю! Начни объяснение нового модуля строго с Уровня 0 (${startDepth.badge}) — легко, образно и без перегруза.`,
      {
        displayText: '⏭️ Переходим к следующему модулю'
      }
    );
  }
}
