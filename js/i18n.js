/**
 * English / Turkish text. English is the key; Turkish lives in TR below.
 * The phone's language decides on first launch; the choice on the home screen is remembered.
 */
const LANG_KEY = 'sudokuai.lang';

function detect() {
  try {
    const saved = localStorage.getItem(LANG_KEY);
    if (saved === 'en' || saved === 'tr') return saved;
  } catch { /* storage unavailable */ }
  const langs = navigator.languages?.length ? navigator.languages : [navigator.language || 'en'];
  return langs.some((l) => String(l).toLowerCase().startsWith('tr')) ? 'tr' : 'en';
}

let current = detect();

export function lang() {
  return current;
}

export function setLang(value) {
  current = value === 'tr' ? 'tr' : 'en';
  try { localStorage.setItem(LANG_KEY, current); } catch { /* not remembered */ }
  document.documentElement.lang = current;
}

/** Picks the text for the current language; for sentences built from values. */
export function L(en, tr) {
  return current === 'tr' ? tr : en;
}

/** Translates a fixed English text, filling {name} placeholders. */
export function t(text, params = {}) {
  const base = current === 'tr' && TR[text] !== undefined ? TR[text] : text;
  return base.replace(/\{(\w+)\}/g, (_, key) => (params[key] ?? `{${key}}`));
}

/** Cell coordinates: R3C5 in English, "3. satır 5. sütun" in Turkish. Arguments are 1-based. */
export function cellName(row, col) {
  return current === 'tr' ? `${row}. satır ${col}. sütun` : `R${row}C${col}`;
}

export function unitName(type, num) {
  if (current === 'tr') return { row: `${num}. satır`, column: `${num}. sütun`, box: `${num}. kutu` }[type];
  return { row: `Row ${num}`, column: `Column ${num}`, box: `Box ${num}` }[type];
}

/** "in this row" style phrase for the unit type. */
export function unitHere(type) {
  if (current === 'tr') return { row: 'Bu satırdaki', column: 'Bu sütundaki', box: 'Bu kutudaki' }[type];
  return `in this ${type}`;
}

const TECHNIQUES = {
  'Naked Single': 'Tek Aday',
  'Hidden Single': 'Gizli Tekli',
  'Naked Pair': 'Açık Çift',
  'Hidden Pair': 'Gizli Çift',
  'Naked Triple': 'Açık Üçlü',
  'Hidden Triple': 'Gizli Üçlü',
  'Naked Quad': 'Açık Dörtlü',
  'Hidden Quad': 'Gizli Dörtlü',
  'Pointing Pair': 'Yönlendiren Çift',
  'Box/Line Reduction': 'Kutu/Satır Eleme',
  'Box/Line': 'Kutu/Satır',
  'Skyscraper': 'Gökdelen',
  'Two-String Kite': 'İki İpli Uçurtma',
  'Simple Coloring': 'Basit Boyama',
  'Empty Rectangle': 'Boş Dikdörtgen',
  'Remote Pairs': 'Uzak Çiftler',
  'XY-Chain': 'XY Zinciri',
  'X-Chain': 'X Zinciri',
  'Unique Rectangle': 'Tekil Dikdörtgen',
  'Forcing Chain': 'Zorlayıcı Zincir',
  'Proof by Contradiction': 'Çelişkiyle Eleme',
  'Advanced Analysis': 'İleri Analiz',
  'Hint': 'İpucu',
};

/** Technique name; X-Wing, Swordfish and similar keep their international names. */
export function tech(name) {
  return current === 'tr' ? (TECHNIQUES[name] || name) : name;
}

const TR = {
  // index.html
  'Loading...': 'Yükleniyor...',
  'Solve Entire Puzzle?': 'Bulmacanın tamamı çözülsün mü?',
  'This will fill in all remaining cells. Are you sure?': 'Kalan tüm hücreler doldurulacak. Emin misin?',
  'Cancel': 'Vazgeç',
  'Yes, Solve': 'Evet, çöz',
  'Statistics': 'İstatistikler',
  'Close': 'Kapat',
  'Train your brain': 'Beynini çalıştır',
  'Continue': 'Devam et',
  'Daily Puzzle': 'Günün Bulmacası',
  'A new puzzle every day': 'Her gün yeni bir bulmaca',
  'Easy': 'Kolay',
  'Medium': 'Orta',
  'Hard': 'Zor',
  'Expert': 'Uzman',
  'Scan': 'Tara',
  'Enter': 'Gir',
  'Stats': 'Skorlar',
  '← Back': '← Geri',
  'New': 'Yeni',
  'Errors': 'Hata',
  'Difficulty': 'Zorluk',
  'Time': 'Süre',
  'Undo': 'Geri al',
  'Erase': 'Sil',
  'Notes': 'Not',
  'Hint': 'İpucu',
  'Edit': 'Düzenle',
  'Editing...': 'Düzenleniyor...',
  'Confirm': 'Onayla',
  'Uploaded puzzle preview': 'Yüklenen bulmacanın önizlemesi',
  'Language': 'Dil',

  // app.js
  'Scanned': 'Taranan',
  'Daily': 'Günlük',
  'Puzzle': 'Bulmaca',
  'Please upload an image file.': 'Lütfen bir resim dosyası seç.',
  'Loading image...': 'Resim yükleniyor...',
  'Waiting for OpenCV.js to load...': 'Görüntü işleme hazırlanıyor...',
  'Detecting Sudoku grid...': 'Sudoku tablosu aranıyor...',
  'Could not detect grid: {error}': 'Tablo bulunamadı: {error}',
  'Recognizing digits...': 'Rakamlar okunuyor...',
  'Initializing OCR engine...': 'Rakam okuyucu hazırlanıyor...',
  'OCR engine ready.': 'Rakam okuyucu hazır.',
  'Recognizing digit {done}/{total}...': 'Rakam okunuyor {done}/{total}...',
  'Found {total} digits ({uncertain} uncertain, highlighted in orange). Tap any cell to correct, then press Confirm.':
    '{total} rakam bulundu ({uncertain} tanesinden emin değilim, turuncuyla işaretli). Düzeltmek için hücreye dokun, sonra Onayla’ya bas.',
  'Found {total} digits. Tap any cell to correct, then press Confirm.':
    '{total} rakam bulundu. Düzeltmek için hücreye dokun, sonra Onayla’ya bas.',
  'Failed to load image.': 'Resim açılamadı.',
  'Enter the puzzle numbers by clicking on cells.': 'Hücrelere dokunarak bulmacadaki rakamları gir.',
  '🎉 Puzzle is already complete!': '🎉 Bulmaca zaten tamam!',
  'No logical hint available for this position.': 'Bu durum için mantıklı bir ipucu bulunamadı.',
  '🎉 Puzzle solved!': '🎉 Bulmaca çözüldü!',
  'Could not solve the puzzle. It may be invalid.': 'Bulmaca çözülemedi. Rakamlarda bir hata olabilir.',
  '🎉 Puzzle completely solved!': '🎉 Bulmacanın tamamı çözüldü!',
  'Cleared all solved cells.': 'Çözülen hücreler temizlendi.',
  "Loading today's puzzle...": 'Günün bulmacası yükleniyor...',
  'Generating puzzle...': 'Bulmaca hazırlanıyor...',
  '❌ Game Over! Too many errors.': '❌ Oyun bitti! Çok fazla hata.',
  'Game Over! 3 errors reached.\n\nStart a new game?': 'Oyun bitti! 3 hata yaptın.\n\nYeni oyun başlatılsın mı?',
  'Found {count} error(s)!': '{count} hata bulundu!',
  '✅ No errors found!': '✅ Hata yok!',
  'Puzzle confirmed! Good luck! 🎯': 'Bulmaca onaylandı! Bol şans! 🎯',
  'Notes mode ON': 'Not modu açık',
  'The saved game could not be opened. Start a new one.': 'Kayıtlı oyun açılamadı. Yeni bir oyun başlat.',
  '🎉 Solved in {time}!': '🎉 {time} sürede çözdün!',
  '🏆 New best time: {time}!': '🏆 Yeni rekor: {time}!',
  ' Daily streak: {streak} 🔥': ' Günlük seri: {streak} 🔥',
  'Daily puzzle': 'Günün bulmacası',
  'Solved today · {streak} day streak 🔥': 'Bugün çözüldü · {streak} günlük seri 🔥',
  'Keep your {streak} day streak going': '{streak} günlük serini sürdür',
  'Solved': 'Çözülen',
  'Played': 'Oynanan',
  'Best': 'En iyi',
  'Daily streak: {streak} · Best: {best}': 'Günlük seri: {streak} · En iyi: {best}',
  '<strong>Puzzle Solved!</strong> All cells have been filled.': '<strong>Bulmaca çözüldü!</strong> Tüm hücreler dolduruldu.',
  'Look at the highlighted cells in the box.': 'Kutudaki işaretli hücrelere bak.',
};
