// Перетаскивание разделителей (drag-resize) между flex-панелями.
// Панели задаются через CSS flex-basis; при перетаскивании вертикального разделителя
// меняем flex-basis соседних панелей (в пикселях относительно контейнера).

export function makeResizable(
  resizer: HTMLElement,
  before: HTMLElement,
  after: HTMLElement,
  direction: 'horizontal' | 'vertical',
): void {
  let startX = 0;
  let startY = 0;
  let startBefore = 0;
  let startAfter = 0;

  resizer.addEventListener('mousedown', (e) => {
    e.preventDefault();
    resizer.classList.add('resizer--active');
    document.body.style.userSelect = 'none';
    document.body.style.cursor = direction === 'horizontal' ? 'col-resize' : 'row-resize';

    const rectBefore = before.getBoundingClientRect();
    const rectAfter = after.getBoundingClientRect();
    if (direction === 'horizontal') {
      startX = e.clientX;
      startBefore = rectBefore.width;
      startAfter = rectAfter.width;
    } else {
      startY = e.clientY;
      startBefore = rectBefore.height;
      startAfter = rectAfter.height;
    }

    const onMove = (ev: MouseEvent) => {
      if (direction === 'horizontal') {
        const dx = ev.clientX - startX;
        applyFlex(before, startBefore + dx);
        applyFlex(after, startAfter - dx);
      } else {
        const dy = ev.clientY - startY;
        applyFlex(before, startBefore + dy);
        applyFlex(after, startAfter - dy);
      }
      window.dispatchEvent(new CustomEvent('algolab:layout'));
    };

    const onUp = () => {
      resizer.classList.remove('resizer--active');
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      window.dispatchEvent(new CustomEvent('algolab:layout'));
    };

    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  });
}

function applyFlex(pane: HTMLElement, px: number): void {
  const minPx = 140;
  pane.style.flex = `0 0 ${Math.max(minPx, px)}px`;
}
