export const ICON_BACKGROUNDS = [
  { id: 'rose', css: 'linear-gradient(135deg, #f43f5e 0%, #be123c 100%)', c1: '#f43f5e', c2: '#be123c' },
  { id: 'coral', css: 'linear-gradient(135deg, #fb923c 0%, #ea580c 100%)', c1: '#fb923c', c2: '#ea580c' },
  { id: 'amber', css: 'linear-gradient(135deg, #fcd34d 0%, #d97706 100%)', c1: '#fcd34d', c2: '#d97706' },
  { id: 'lime', css: 'linear-gradient(135deg, #a3e635 0%, #65a30d 100%)', c1: '#a3e635', c2: '#65a30d' },
  { id: 'emerald', css: 'linear-gradient(135deg, #34d399 0%, #059669 100%)', c1: '#34d399', c2: '#059669' },
  { id: 'teal', css: 'linear-gradient(135deg, #2dd4bf 0%, #0d9488 100%)', c1: '#2dd4bf', c2: '#0d9488' },
  { id: 'sky', css: 'linear-gradient(135deg, #38bdf8 0%, #0284c7 100%)', c1: '#38bdf8', c2: '#0284c7' },
  { id: 'indigo', css: 'linear-gradient(135deg, #818cf8 0%, #4f46e5 100%)', c1: '#818cf8', c2: '#4f46e5' },
  { id: 'violet', css: 'linear-gradient(135deg, #c084fc 0%, #7e22ce 100%)', c1: '#c084fc', c2: '#7e22ce' },
  { id: 'pink', css: 'linear-gradient(135deg, #f472b6 0%, #db2777 100%)', c1: '#f472b6', c2: '#db2777' },
  { id: 'obsidian', css: 'linear-gradient(135deg, #3f3f46 0%, #18181b 100%)', c1: '#3f3f46', c2: '#18181b' },
  { id: 'stone', css: 'linear-gradient(135deg, #e7e5e4 0%, #a8a29e 100%)', c1: '#e7e5e4', c2: '#a8a29e' },
];

const GLYPH_IDS = [
  'grass', 'craft', 'creeper', 'fox', 'enderchest', 'gapple',
  'book', 'lantern', 'pickaxe', 'sword', 'diamond', 'pearl',
  'anvil', 'cauldron', 'backpack', 'honey', 'spyglass', 'gear',
];

export const ICON_GLYPHS = GLYPH_IDS.map(id => ({ id, src: `/icons/3d/${id}.png` }));

export function renderIconDataUrl(bgId, glyphId) {
  const bg = ICON_BACKGROUNDS.find(b => b.id === bgId) || ICON_BACKGROUNDS[0];
  const glyph = ICON_GLYPHS.find(g => g.id === glyphId) || ICON_GLYPHS[0];

  return new Promise((resolve) => {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const grad = ctx.createLinearGradient(0, 0, 128, 128);
    grad.addColorStop(0, bg.c1);
    grad.addColorStop(1, bg.c2);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);

    const img = new Image();
    img.onload = () => {
      try {
        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.34)';
        ctx.shadowBlur = 10;
        ctx.shadowOffsetY = 4;
        ctx.drawImage(img, 10, 10, 108, 108);
        ctx.restore();
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(canvas.toDataURL('image/png'));
      }
    };
    img.onerror = () => resolve(canvas.toDataURL('image/png'));
    img.src = glyph.src;
  });
}

export async function randomIconPreset() {
  const bg = ICON_BACKGROUNDS[Math.floor(Math.random() * ICON_BACKGROUNDS.length)];
  const glyph = ICON_GLYPHS[Math.floor(Math.random() * ICON_GLYPHS.length)];
  const dataUrl = await renderIconDataUrl(bg.id, glyph.id);
  return { bgId: bg.id, glyphId: glyph.id, dataUrl };
}
