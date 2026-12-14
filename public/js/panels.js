// Placeholder panels. Later features replace them by calling
// app.registerPanel({id: 'tonight' | 'satellites' | 'learn', ...}) with the same id.
const soon = (blurb) => (container) => {
  const p = document.createElement('div');
  p.className = 'soon';
  p.innerHTML = '<strong>Próximamente</strong>';
  const t = document.createElement('p');
  t.textContent = blurb;
  p.append(t);
  container.append(p);
};

export function registerStubPanels(app) {
  app.registerPanel({ id: 'tonight', title: 'Esta noche', icon: 'moon', order: 20, render: soon('Qué mirar hoy: la estrella más brillante, los planetas, la Luna y una curiosidad del día.') });
  app.registerPanel({ id: 'satellites', title: 'Satélites', icon: 'sat', order: 30, render: soon('La Estación Espacial y otros satélites que se ven a simple vista, en vivo.') });
  app.registerPanel({ id: 'learn', title: 'Aprender', icon: 'book', order: 40, render: soon('Constelaciones, magnitudes y juegos para aprender el cielo del sur.') });
}
