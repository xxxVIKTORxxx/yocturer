import { CONFIG } from './config.js';

export class CourseManager {
  constructor(llmClient, uiCallbacks) {
    this.llm = llmClient;
    this.ui = uiCallbacks;

    this.state = 'ONBOARDING'; // ONBOARDING | TEACHING | COMPLETED
    this.courseTitle = '';
    this.modules = [];
    this.currentModuleIndex = 0;
    this.history = [];
  }

  reset() {
    this.state = 'ONBOARDING';
    this.courseTitle = '';
    this.modules = [];
    this.currentModuleIndex = 0;
    this.history = [];

    this.ui.resetBoard();
    this.ui.clearChat();
    this.ui.addMessage('teacher', CONFIG.GREETING_TEXT);
    this.ui.speak(CONFIG.GREETING_TEXT);
  }

  async handleStudentInput(text) {
    if (!text.trim()) return;

    this.ui.addMessage('student', text);
    this.ui.setThinking(true);

    try {
      if (this.state === 'ONBOARDING') {
        await this.generateSyllabusAndStart(text);
      } else {
        await this.processLessonTurn(text);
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
    this.state = 'TEACHING';

    this.history = [
      { role: 'user', content: `Хочу изучить: ${topicRequest}` },
      { role: 'assistant', content: result.speech }
    ];

    this.ui.updateCourseHeader(this.courseTitle);
    this.ui.renderSyllabus(this.modules, this.currentModuleIndex);
    this.ui.updateSlide(result.slide_title, result.slide_content);
    this.ui.showNextButton(true);

    const speechText = result.speech || 'Отличная тема! Я составил план курса на доске. Давай начнем с первого модуля.';
    this.ui.addMessage('teacher', speechText);
    this.ui.speak(speechText);
  }

  async processLessonTurn(studentMessage) {
    const currentModule = this.modules[this.currentModuleIndex];
    const nextModule = this.modules[this.currentModuleIndex + 1];

    const contextPrompt = `${CONFIG.LESSON_SYSTEM_PROMPT}

ТЕКУЩИЙ КОНТЕКСТ УРОКА:
- Курс: "${this.courseTitle}"
- Текущий модуль (${this.currentModuleIndex + 1} из ${this.modules.length}): "${currentModule?.title || ''}"
- Следующий модуль: "${nextModule ? nextModule.title : 'НЕТ (это последний модуль)'}"`;

    this.history.push({ role: 'user', content: studentMessage });

    const recentHistory = this.history.slice(-10);
    const messages = [{ role: 'system', content: contextPrompt }, ...recentHistory];

    const result = await this.llm.sendChat(messages);
    this.history.push({ role: 'assistant', content: result.speech });

    if (result.move_to_next_module) {
      if (this.modules[this.currentModuleIndex]) {
        this.modules[this.currentModuleIndex].status = 'completed';
      }

      if (this.currentModuleIndex + 1 < this.modules.length) {
        this.currentModuleIndex += 1;
        this.modules[this.currentModuleIndex].status = 'current';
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

    this.ui.renderSyllabus(this.modules, this.currentModuleIndex);
    if (result.slide_title || result.slide_content) {
      this.ui.updateSlide(result.slide_title, result.slide_content);
    }

    const speechText = result.speech || 'Продолжаем! Есть ли вопросы по этому шагу?';
    this.ui.addMessage('teacher', speechText);
    this.ui.speak(speechText);
  }

  async forceNextStep() {
    if (this.state !== 'TEACHING') return;
    await this.handleStudentInput('Всё понятно, давай переходить к следующему модулю!');
  }

  async requestDeepDive() {
    if (this.state !== 'TEACHING') return;
    await this.handleStudentInput(
      'Не переходи к следующему модулю. Разбери эту тему максимально глубоко: объясни внутреннюю механику, подводные камни, приведи детальный реальный пример на доске и дай мне одну практическую задачу для закрепления.'
    );
  }
}