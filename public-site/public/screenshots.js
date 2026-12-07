const viewer = document.getElementById('screenshot-dialog');
let openedFrom = null;
document.querySelectorAll('[data-image]').forEach((button) =>
  button.addEventListener('click', () => {
    openedFrom = button;
    viewer.querySelector('img').src = button.dataset.image;
    viewer.querySelector('img').alt = button.dataset.label;
    document.getElementById('screenshot-title').textContent = button.dataset.label;
    viewer.showModal();
  }),
);
viewer.querySelector('.dialog-close').addEventListener('click', () => viewer.close());
viewer.addEventListener('close', () => openedFrom?.focus());
viewer.addEventListener('click', (event) => {
  if (event.target === viewer) {
    const r = viewer.getBoundingClientRect();
    if (
      event.clientX < r.left ||
      event.clientX > r.right ||
      event.clientY < r.top ||
      event.clientY > r.bottom
    )
      viewer.close();
  }
});
