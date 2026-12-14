// Learning module entry point: info cards, "Esta noche", "Aprender" and magnitude matching.
import { setupMagnitude } from './magnitude.js';
import { restoreBackup } from './override.js';
import { createHighlight } from './highlight.js';
import { installCards } from './cards.js';
import { registerTonight } from './tonight.js';
import { createNav } from './nav.js';
import { homeView } from './home.js';
import { lessonView } from './lesson.js';
import { quizView } from './quiz-ui.js';
import { magtestView } from './magtest.js';
import { store } from './store.js';

export async function install(app) {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = new URL('../../css/learn.css', import.meta.url).href;
  document.head.append(link);

  restoreBackup(app);
  setupMagnitude(app);
  const hl = createHighlight(app);
  installCards(app);
  registerTonight(app);

  let pending = null;
  const views = { home: homeView, lesson: lessonView, quiz: quizView, magtest: magtestView };
  app.registerPanel({
    id: 'learn', title: 'Aprender', icon: 'book', order: 40,
    render(box) {
      box.scrollTop = 0;
      const nav = createNav(box, app, hl, views);
      const p = pending;
      pending = null;
      nav.show(p?.view || 'home', p?.arg);
      return () => nav.destroy();
    },
  });
  app.learn = {
    openLesson(code) { pending = { view: 'lesson', arg: code }; app.openPanel('learn'); },
    openMagTest() { pending = { view: 'magtest' }; app.openPanel('learn'); },
    openQuiz() { pending = { view: 'quiz' }; app.openPanel('learn'); },
    highlight: hl,
  };

  // first run: show "Esta noche" with the magnitude onboarding card once a location is known
  let opened = false;
  const maybeOpen = () => {
    if (opened || store.get('magDone', false) || store.get('magSkip', false)) return;
    opened = true;
    app.openPanel('tonight');
  };
  if (!app.firstRun) app.on('ready', maybeOpen);
  else app.on('location', maybeOpen);
}
