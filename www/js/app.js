/**
 * Main Application Controller
 * Orchestrates image upload, OCR, grid display, solving, and game mode
 */
import { SudokuGrid } from './grid.js';
import { SudokuSolver } from './solver.js';
import { CandidateManager } from './candidates.js';
import { ImageProcessor } from './imageProcessor.js';
import { OCREngine } from './ocrEngine.js';
import { PuzzleLibrary } from './puzzles.js';
import { t, L, lang, setLang, cellName, tech } from './i18n.js';
import {
  DIFFICULTIES, saveGame, loadGame, clearGame, loadStats, recordStart, recordWin,
  currentStreak, formatTime, localDay, dayDistance,
} from './storage.js';

class App {
  constructor() {
    this.gridUI = new SudokuGrid('grid-container');
    this.solver = new SudokuSolver();
    this.candidateManager = new CandidateManager();
    this.imageProcessor = new ImageProcessor();
    this.ocrEngine = new OCREngine();


    this.hintHistory = [];
    this.hintIndex = -1;
    this.puzzleLoaded = false;

    // Game mode state
    this.gameMode = false;
    this.solution = null;
    this.undoStack = [];
    this.errorCount = 0;
    this.timerInterval = null;
    this.timerSeconds = 0;
    this.notesMode = false;
    this.userNotes = Array.from({ length: 9 }, () => Array.from({ length: 9 }, () => new Set()));
    this.difficulty = null;
    this.isDaily = false;
    this.gameDay = null;
    this.gameFinished = false;

    // Track player moves for undo
    this.gridUI.onCellChange = (r, c, val, oldVal) => this._onPlayerMove(r, c, val, oldVal);

    this._applyStaticText();
    this._bindEvents();
    this._updateUI();
    this._renderHome();
  }

  /* ── Event Binding ──────────────────────────── */
  _bindEvents() {
    // Scan button
    const scanBtn = document.getElementById('btn-scan');
    const fileInput = document.getElementById('file-input');
    scanBtn.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (file) this._handleImage(file);
    });

    // Paste support
    document.addEventListener('paste', (e) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) this._handleImage(file);
          break;
        }
      }
    });

    // Buttons
    document.getElementById('btn-next-step').addEventListener('click', () => this._nextStep());
    document.getElementById('btn-solve-all').addEventListener('click', () => this._solveAll());
    document.getElementById('btn-clear').addEventListener('click', () => this._clearSolved());
    document.getElementById('btn-new').addEventListener('click', () => this._newPuzzle());
    document.getElementById('btn-back').addEventListener('click', () => this._newPuzzle());
    document.getElementById('btn-edit-toggle').addEventListener('click', () => this._toggleEdit());
    document.getElementById('btn-manual-entry').addEventListener('click', () => this._manualEntry());
    document.getElementById('btn-candidates').addEventListener('click', () => this._toggleCandidates());
    document.getElementById('btn-undo').addEventListener('click', () => this._undo());
    document.getElementById('btn-check').addEventListener('click', () => this._checkErrors());

    // Difficulty buttons
    document.querySelectorAll('.diff-btn').forEach(btn => {
      btn.addEventListener('click', () => this._startGame(btn.dataset.difficulty));
    });

    // Hint navigation
    document.getElementById('btn-hint-prev').addEventListener('click', () => this._navHint(-1));
    document.getElementById('btn-hint-next').addEventListener('click', () => this._navHint(1));
    const closeHint = (e) => {
      e.preventDefault();
      e.stopPropagation();
      document.getElementById('hint-panel').classList.add('hidden');
      this.gridUI.clearHighlights();
      if (this.gameMode) this.gridUI.enableEditing();
    };
    document.getElementById('btn-hint-close').addEventListener('click', closeHint);
    document.getElementById('btn-hint-close').addEventListener('touchend', closeHint);

    // Confirm modal
    document.getElementById('modal-confirm').addEventListener('click', () => this._confirmSolve());
    document.getElementById('modal-cancel').addEventListener('click', () => this._hideModal());

    // Toast close
    document.getElementById('toast-close').addEventListener('click', () => this._hideToast());

    // Saved game, daily puzzle and statistics
    document.getElementById('btn-continue').addEventListener('click', () => this._resumeGame());
    document.getElementById('btn-daily').addEventListener('click', () => this._startGame('medium', { daily: true }));
    document.getElementById('btn-stats').addEventListener('click', () => this._showStats());
    document.getElementById('btn-lang').addEventListener('click', () => {
      setLang(lang() === 'tr' ? 'en' : 'tr');
      this._applyStaticText();
      this._renderHome();
    });
    document.getElementById('stats-close').addEventListener('click', () => {
      document.getElementById('stats-modal').classList.add('hidden');
    });

    // The OS may end the app while it is in the background; save before that can happen.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') this._persist();
    });
    window.addEventListener('pagehide', () => this._persist());
  }

  /* ── Image Handling ─────────────────────────── */
  async _handleImage(file) {
    if (!file.type.startsWith('image/')) {
      this._showToast(t('Please upload an image file.'), 'error');
      return;
    }

    this._showLoading(t('Loading image...'));

    const img = new Image();
    img.onload = async () => {
      // Draw to canvas for OpenCV
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0);

      // Show preview
      document.getElementById('preview-img').src = img.src;
      document.getElementById('preview-area').classList.remove('hidden');

      // Wait for OpenCV
      if (typeof cv === 'undefined') {
        this._showLoading(t('Waiting for OpenCV.js to load...'));
        await this._waitForOpenCV();
      }

      this._showLoading(t('Detecting Sudoku grid...'));
      const result = await this.imageProcessor.process(canvas);

      if (!result.success) {
        this._hideLoading();
        this._showToast(t('Could not detect grid: {error}', { error: result.error }), 'error');
        return;
      }

      this._showLoading(t('Recognizing digits...'));
      const { grid, confidences } = await this.ocrEngine.recognizeGrid(result.cells, (msg) => {
        this._showLoading(msg);
      });

      this._loadPuzzle(grid);
      this._hideLoading();

      // Count detected digits and uncertain ones
      let totalDigits = 0;
      let uncertainCount = 0;
      const uncertainHighlights = [];

      for (let r = 0; r < 9; r++) {
        for (let c = 0; c < 9; c++) {
          if (grid[r][c] !== 0) {
            totalDigits++;
            if (confidences[r][c] < 70) {
              uncertainCount++;
              uncertainHighlights.push({ row: r, col: c, color: 'warning' });
            }
          }
        }
      }

      // Enable full editing for OCR review — user can change ANY cell
      this.gridUI.editAll = true;
      this.gridUI.enableEditing();
      this.gridUI.editing = true;
      const btn = document.getElementById('btn-edit-toggle');
      if (btn) {
        btn.classList.remove('hidden');
        btn.querySelector('.tool-icon').textContent = '✅';
        btn.querySelector('.tool-label').textContent = t('Confirm');
        btn.classList.add('active');
      }

      if (uncertainCount > 0) {
        // Highlight uncertain cells
        this.gridUI.highlightCells(uncertainHighlights);
        this._showToast(
          t('Found {total} digits ({uncertain} uncertain, highlighted in orange). Tap any cell to correct, then press Confirm.', { total: totalDigits, uncertain: uncertainCount }),
          'info'
        );
      } else {
        this._showToast(t('Found {total} digits. Tap any cell to correct, then press Confirm.', { total: totalDigits }), 'success');
      }
    };

    img.onerror = () => {
      this._hideLoading();
      this._showToast(t('Failed to load image.'), 'error');
    };

    const reader = new FileReader();
    reader.onload = (e) => { img.src = e.target.result; };
    reader.readAsDataURL(file);
  }

  _waitForOpenCV() {
    return new Promise((resolve) => {
      if (typeof cv !== 'undefined' && cv.Mat) { resolve(); return; }
      const check = setInterval(() => {
        if (typeof cv !== 'undefined' && cv.Mat) {
          clearInterval(check);
          resolve();
        }
      }, 200);
      // Timeout after 30s
      setTimeout(() => { clearInterval(check); resolve(); }, 30000);
    });
  }

  /* ── Puzzle Loading ─────────────────────────── */
  _loadPuzzle(grid) {
    this.gridUI.loadPuzzle(grid);
    this.puzzleLoaded = true;
    this.hintHistory = [];
    this.hintIndex = -1;
    this.solver.resetEliminations();
    this._updateUI();
    this._showScreen('game');
  }

  _manualEntry() {
    const empty = Array.from({ length: 9 }, () => Array(9).fill(0));
    this._loadPuzzle(empty);
    this._toggleEdit();
    this._showToast(t('Enter the puzzle numbers by clicking on cells.'), 'info');
  }

  /* ── Solving ────────────────────────────────── */
  _nextStep() {
    if (!this.puzzleLoaded) return;

    // Only disable editing in solver mode, not game mode
    if (!this.gameMode) {
      this.gridUI.disableEditing();
      document.getElementById('btn-edit-toggle').textContent = '✏️ ' + t('Edit');
      document.getElementById('btn-edit-toggle').classList.remove('active');
    }

    const grid = this.gridUI.getGrid();

    if (this.solver.isComplete(grid)) {
      this._showToast(t('🎉 Puzzle is already complete!'), 'success');
      return;
    }

    let step = this.solver.getNextStep(grid);

    if (!step) {
      this._showToast(t('No logical hint available for this position.'), 'error');
      return;
    }

    // Break into sub-steps (sudoku.com style)
    this.currentSubSteps = this._breakIntoSubSteps(step);
    this.currentSubStepIndex = 0;
    this.pendingStep = step;
    this._valuePlaced = false;

    document.getElementById('hint-panel').classList.remove('hidden');
    this._renderSubStep();
    this._updateUI();
  }

  _breakIntoSubSteps(step) {
    const { type, cell, value, highlights } = step;

    const badges = {
      naked_single: { label: 'Naked Single', cls: 'badge-green' },
      hidden_single: { label: 'Hidden Single', cls: 'badge-purple' },
      naked_pair: { label: 'Naked Pair', cls: 'badge-orange' },
      hidden_pair: { label: 'Hidden Pair', cls: 'badge-purple' },
      pointing_pair: { label: 'Pointing Pair', cls: 'badge-orange' },
      box_line_reduction: { label: 'Box/Line', cls: 'badge-blue' },
      naked_triple: { label: 'Naked Triple', cls: 'badge-orange' },
      x_wing: { label: 'X-Wing', cls: 'badge-red' },
      xy_wing: { label: 'XY-Wing', cls: 'badge-red' },
    };
    const found = badges[type] || { label: 'Hint', cls: 'badge-blue' };
    const badge = { ...found, label: tech(found.label) };

    const at = cell ? cellName(cell.row + 1, cell.col + 1) : '';

    if (type === 'naked_single' && cell) {
      const cellHL = [{ row: cell.row, col: cell.col, color: 'info' }];
      const peerHL = highlights ? highlights.filter(h => h.color !== 'success') : [];
      return [
        { text: L(`Look at <strong>${at}</strong>. What number can go here?`, `<strong>${at}</strong> hücresine bak. Buraya hangi rakam gelebilir?`), highlights: cellHL, badge },
        { text: L(`All other numbers are already in its row, column, or box \u2014 only <strong>${value}</strong> is left.`, `Diğer rakamların hepsi satırında, sütununda ya da kutusunda zaten var; geriye yalnız <strong>${value}</strong> kalıyor.`), highlights: [...cellHL, ...peerHL], badge },
        { text: L(`Place <strong>${value}</strong> at ${at}! \u2713`, `${at} hücresine <strong>${value}</strong> yaz! \u2713`), highlights: [{ row: cell.row, col: cell.col, color: 'success' }], placeValue: true, badge },
      ];
    }

    if (type === 'hidden_single' && cell) {
      const unitName = step.unitLabel || L('this unit', 'bu birim');
      const blockHL = highlights ? highlights.filter(h => h.color === 'info' || h.color === 'warning') : [];
      return [
        { text: L(`Look at <strong>${unitName}</strong>. Where can <strong>${value}</strong> go?`, `<strong>${unitName}</strong> bölümüne bak. <strong>${value}</strong> nereye gelebilir?`), highlights: [...blockHL, { row: cell.row, col: cell.col, color: 'info' }], badge },
        { text: L(`Other cells are blocked by existing <strong>${value}</strong>s nearby.`, `Diğer hücreler, yakındaki <strong>${value}</strong> rakamları yüzünden engelli.`), highlights: highlights || [], badge },
        { text: L(`Only place for <strong>${value}</strong> is <strong>${at}</strong>! \u2713`, `<strong>${value}</strong> için tek yer <strong>${at}</strong>! \u2713`), highlights: [{ row: cell.row, col: cell.col, color: 'success' }], placeValue: true, badge },
      ];
    }

    if ((type === 'pointing_pair' || type === 'box_line_reduction') && highlights) {
      const primaryHL = highlights.filter(h => h.color === 'primary');
      return [
        { text: t('Look at the highlighted cells in the box.'), highlights: primaryHL, badge },
        { text: step.explanation, highlights, applyElimination: true, badge },
      ];
    }

    return [{ text: step.explanation, highlights: highlights || [], placeValue: !!(cell && value), badge }];
  }

  _renderSubStep() {
    const sub = this.currentSubSteps[this.currentSubStepIndex];
    const total = this.currentSubSteps.length;
    const idx = this.currentSubStepIndex;

    document.getElementById('hint-content').innerHTML = sub.text;

    // Badge
    const badgeEl = document.getElementById('hint-badge');
    if (sub.badge) {
      badgeEl.textContent = sub.badge.label;
      badgeEl.className = 'hint-badge ' + sub.badge.cls;
    }

    // Dots
    const dots = document.getElementById('hint-dots');
    dots.innerHTML = '';
    for (let i = 0; i < total; i++) {
      const d = document.createElement('span');
      d.className = 'hint-dot' + (i < idx ? ' done' : '') + (i === idx ? ' active' : '');
      dots.appendChild(d);
    }

    // Arrows
    document.getElementById('btn-hint-prev').disabled = idx === 0;
    document.getElementById('btn-hint-next').disabled = idx === total - 1;

    // Highlights
    this.gridUI.clearHighlights();
    if (sub.highlights) this.gridUI.highlightCells(sub.highlights);

    // Place value on final step
    if (sub.placeValue && !this._valuePlaced && this.pendingStep?.cell) {
      this._valuePlaced = true;
      const { row, col } = this.pendingStep.cell;
      const prevVal = this.gridUI.grid[row][col];
      this.gridUI.setValue(row, col, this.pendingStep.value);
      this._showCandidatesWithEliminations();
      this.hintHistory.push(this.pendingStep);
      this.hintIndex = this.hintHistory.length - 1;
      // Push to undo stack so hints can be undone
      this.undoStack.push({ row, col, prevVal, newVal: this.pendingStep.value });
      document.getElementById('btn-undo').disabled = false;
      if (this.gameMode) this._updateGameBar();
      const g = this.gridUI.getGrid();
      if (this.solver.isComplete(g)) {
        if (this.gameMode && this.solution && this._isCorrect(g)) {
          this._finishWin();
        } else {
          setTimeout(() => { this._showToast(t('🎉 Puzzle solved!'), 'success'); }, 500);
        }
        setTimeout(() => document.getElementById('hint-panel').classList.add('hidden'), 500);
      } else {
        this._persist();
      }
    }
    if (sub.applyElimination && !this._valuePlaced) {
      this._valuePlaced = true;
      this._showCandidatesWithEliminations();
      this.hintHistory.push(this.pendingStep);
      this.hintIndex = this.hintHistory.length - 1;
    }
  }

  _solveAll() {
    if (!this.puzzleLoaded) return;
    this._showModal();
  }

  _confirmSolve() {
    this._hideModal();
    this.gridUI.disableEditing();
    this._endSavedGame();

    const grid = this.gridUI.getGrid();
    const solved = this.solver.solveComplete(grid);

    if (!solved) {
      this._showToast(t('Could not solve the puzzle. It may be invalid.'), 'error');
      return;
    }

    // Animate solution
    let delay = 0;
    const originals = this.gridUI.getOriginals();
    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < 9; c++) {
        if (!originals.has(`${r},${c}`) && grid[r][c] === 0) {
          delay += 35;
          setTimeout(() => {
            this.gridUI.setValue(r, c, solved[r][c], true);
          }, delay);
        }
      }
    }

    setTimeout(() => {
      this._showToast(t('🎉 Puzzle completely solved!'), 'success');
      this._renderHint({
        type: 'complete',
        explanation: t('<strong>Puzzle Solved!</strong> All cells have been filled.'),
      });
    }, delay + 200);
  }

  /* ── UI Controls ────────────────────────────── */
  _clearSolved() {
    if (!this.puzzleLoaded) return;
    const originals = this.gridUI.getOriginals();
    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < 9; c++) {
        if (!originals.has(`${r},${c}`)) {
          this.gridUI.setValue(r, c, 0, false);
        }
      }
    }
    this.gridUI.clearHighlights();
    this.hintHistory = [];
    this.hintIndex = -1;
    this.solver.resetEliminations();
    this._renderHint(null);
    this._showToast(t('Cleared all solved cells.'), 'info');
  }

  _newPuzzle() {
    // Leaving the board keeps an unfinished game; the home screen offers to continue it.
    this._persist();
    this.puzzleLoaded = false;
    this.hintHistory = [];
    this.hintIndex = -1;
    this.solver.resetEliminations();
    this.gridUI.clearHighlights();
    this._renderHint(null);
    this._updateUI();
    this._showScreen('home');
    document.getElementById('preview-area').classList.add('hidden');
    document.getElementById('file-input').value = '';
    document.getElementById('hint-panel').classList.add('hidden');
    // Reset game state
    this._stopTimer();
    this.gameMode = false;
    this.solution = null;
    this.undoStack = [];
    this.errorCount = 0;
    this.difficulty = null;
    this.isDaily = false;
    this._renderHome();
  }

  /* ── Game Mode ─────────────────────────────── */
  async _startGame(difficulty, { daily = false } = {}) {
    this._showLoading(daily ? t("Loading today's puzzle...") : t('Generating puzzle...'));

    let puzzle, solution;
    let found = false;
    const today = localDay();

    if (daily) {
      const pick = PuzzleLibrary.getDaily(dayDistance('1970-01-01', today), (p) => this.solver.canSolveLogically(p));
      puzzle = pick.puzzle;
      solution = pick.solution;
      found = true;
    }

    // Try API first (up to 3 attempts)
    for (let attempt = 0; attempt < 3 && !found; attempt++) {
      try {
        const apiDiff = { easy: 'Easy', medium: 'Medium', hard: 'Hard', expert: 'Hard' }[difficulty] || 'Medium';
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 4000);

        const res = await fetch(`https://sudoku-api.vercel.app/api/dosuku?query={newboard(limit:1,type:${apiDiff}){grids{value,solution,difficulty}}}`, {
          signal: controller.signal
        });
        clearTimeout(timeout);

        const data = await res.json();
        const grid = data.newboard.grids[0];

        // Validate: must be solvable with supported logical hints
        if (this.solver.canSolveLogically(grid.value)) {
          puzzle = grid.value;
          solution = grid.solution;
          found = true;
          console.log(`Puzzle from API validated ✓ (attempt ${attempt + 1})`);
        } else {
          console.log(`API puzzle needs unsupported logic, retrying... (${attempt + 1}/3)`);
        }
      } catch (err) {
        console.log('API attempt failed:', err.message);
      }
    }

    // Fallback to local library with validation
    if (!found) {
      console.log('Using local library with validation');
      for (let i = 0; i < 20; i++) {
        const local = PuzzleLibrary.getRandom(difficulty);
        if (this.solver.canSolveLogically(local.puzzle)) {
          puzzle = local.puzzle;
          solution = local.solution;
          found = true;
          console.log(`Local puzzle validated ✓ (attempt ${i + 1})`);
          break;
        }
      }
    }

    // Last resort: use any local puzzle (shouldn't happen normally)
    if (!found) {
      const local = PuzzleLibrary.getRandom(difficulty);
      puzzle = local.puzzle;
      solution = local.solution;
    }

    this._hideLoading();
    this.solution = solution;
    this.gameMode = true;
    this.undoStack = [];
    this.errorCount = 0;
    this.notesMode = false;
    this.userNotes = Array.from({ length: 9 }, () => Array.from({ length: 9 }, () => new Set()));
    this.difficulty = difficulty;
    this.isDaily = daily;
    this.gameDay = today;
    this.gameFinished = false;

    this._loadPuzzle(puzzle);
    this.gridUI.enableEditing();
    this._showDifficulty();
    document.getElementById('game-errors').textContent = '0/3';

    this._startTimer();
    this._updateGameBar();
    recordStart(difficulty);
    this._persist();
  }

  _showDifficulty() {
    const labels = { easy: t('Easy'), medium: t('Medium'), hard: t('Hard'), expert: t('Expert'), scanned: t('Scanned') };
    const diffEl = document.getElementById('game-difficulty');
    diffEl.textContent = this.isDaily ? t('Daily') : (labels[this.difficulty] || this.difficulty);
    diffEl.className = 'info-value info-difficulty diff-' + this.difficulty;
  }

  /* ── Saved game ─────────────────────────────── */
  _persist() {
    if (!this.gameMode || !this.solution || this.gameFinished || !this.puzzleLoaded) return;
    saveGame({
      difficulty: this.difficulty,
      isDaily: this.isDaily,
      day: this.gameDay,
      grid: this.gridUI.getGrid(),
      originals: [...this.gridUI.getOriginals()],
      solution: this.solution,
      seconds: this.timerSeconds,
      errors: this.errorCount,
      notes: this.userNotes.map((row) => row.map((set) => [...set])),
      savedAt: Date.now(),
    });
  }

  _endSavedGame() {
    this.gameFinished = true;
    clearGame();
  }

  _resumeGame() {
    const saved = loadGame();
    if (!saved) {
      this._showToast(t('The saved game could not be opened. Start a new one.'), 'error');
      this._renderHome();
      return;
    }
    this.solution = saved.solution;
    this.gameMode = true;
    this.undoStack = [];
    this.errorCount = saved.errors || 0;
    this.notesMode = false;
    this.userNotes = (saved.notes || []).length === 9
      ? saved.notes.map((row) => row.map((list) => new Set(list)))
      : Array.from({ length: 9 }, () => Array.from({ length: 9 }, () => new Set()));
    this.difficulty = saved.difficulty;
    this.isDaily = !!saved.isDaily;
    this.gameDay = saved.day || localDay();
    this.gameFinished = false;

    this.gridUI.loadPuzzle(saved.grid, saved.originals);
    this.puzzleLoaded = true;
    this.hintHistory = [];
    this.hintIndex = -1;
    this.solver.resetEliminations();
    this._updateUI();
    this._showScreen('game');
    this.gridUI.enableEditing();
    // Wrong entries stay marked after a restart.
    for (let r = 0; r < 9; r++)
      for (let c = 0; c < 9; c++)
        if (saved.grid[r][c] !== 0 && saved.grid[r][c] !== this.solution[r][c]) this.gridUI.cells[r][c].classList.add('error-cell');
    this.gridUI.showCandidates(this.userNotes);
    document.getElementById('btn-candidates').classList.remove('active');
    this._showDifficulty();
    this._startTimer(saved.seconds || 0);
    this._updateGameBar();
  }

  _finishWin() {
    this._stopTimer();
    this.gridUI.disableEditing();
    const isNewDailyWin = this.isDaily && this.gameDay === localDay();
    const stats = DIFFICULTIES.includes(this.difficulty)
      ? recordWin(this.difficulty, this.timerSeconds, isNewDailyWin)
      : null;
    this._endSavedGame();
    const time = formatTime(this.timerSeconds);
    let message = t('🎉 Solved in {time}!', { time });
    if (stats?.newBest) message = t('🏆 New best time: {time}!', { time });
    if (isNewDailyWin) message += t(' Daily streak: {streak} 🔥', { streak: currentStreak(stats.stats) });
    setTimeout(() => this._showToast(message, 'success'), 300);
  }

  /** Fixed page text marked with data-i18n (text) or data-i18n-alt (image description). */
  _applyStaticText() {
    document.documentElement.lang = lang();
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      if (!el.dataset.en) el.dataset.en = el.textContent.trim();
      el.textContent = t(el.dataset.en);
    });
    document.querySelectorAll('[data-i18n-alt]').forEach((el) => {
      if (!el.dataset.en) el.dataset.en = el.getAttribute('alt');
      el.setAttribute('alt', t(el.dataset.en));
    });
    document.getElementById('btn-lang').textContent = lang() === 'tr' ? 'English' : 'Türkçe';
    if (this.difficulty) this._showDifficulty();
  }

  /* ── Home & statistics ──────────────────────── */
  _renderHome() {
    const saved = loadGame();
    const cont = document.getElementById('btn-continue');
    if (saved) {
      const labels = { easy: t('Easy'), medium: t('Medium'), hard: t('Hard'), expert: t('Expert'), scanned: t('Scanned') };
      const name = saved.isDaily ? t('Daily puzzle') : (labels[saved.difficulty] || t('Puzzle'));
      document.getElementById('continue-detail').textContent = `${name} · ${formatTime(saved.seconds || 0)}`;
      cont.classList.remove('hidden');
    } else {
      cont.classList.add('hidden');
    }

    const stats = loadStats();
    const today = localDay();
    const doneToday = stats.daily.lastWon === today;
    const streak = currentStreak(stats, today);
    document.getElementById('daily-detail').textContent = doneToday
      ? t('Solved today · {streak} day streak 🔥', { streak })
      : streak > 0 ? t('Keep your {streak} day streak going', { streak }) : t('A new puzzle every day');
    document.getElementById('btn-daily').classList.toggle('done', doneToday);
  }

  _showStats() {
    const stats = loadStats();
    const labels = { easy: t('Easy'), medium: t('Medium'), hard: t('Hard'), expert: t('Expert') };
    const rows = DIFFICULTIES.map((d) => {
      const s = stats.byDifficulty[d];
      const best = s.bestSeconds === null ? '—' : formatTime(s.bestSeconds);
      return `<tr><td>${labels[d]}</td><td>${s.won}</td><td>${s.started}</td><td>${best}</td></tr>`;
    }).join('');
    document.getElementById('stats-table').innerHTML =
      `<tr><th></th><th>${t('Solved')}</th><th>${t('Played')}</th><th>${t('Best')}</th></tr>${rows}`;
    document.getElementById('stats-streak').textContent =
      t('Daily streak: {streak} · Best: {best}', { streak: currentStreak(stats), best: stats.daily.bestStreak });
    document.getElementById('stats-modal').classList.remove('hidden');
  }

  _onPlayerMove(r, c, val, oldVal = 0) {
    if (val === oldVal) return;

    if (this.notesMode && this.gameMode && val >= 1 && val <= 9) {
      // Notes mode: toggle pencil mark, don't place value
      // Revert the setValue that grid.js already did
      this.gridUI.setValue(r, c, oldVal, false);
      if (oldVal !== 0) return;

      const notes = this.userNotes[r][c];
      const hadNote = notes.has(val);
      if (notes.has(val)) {
        notes.delete(val);
      } else {
        notes.add(val);
      }
      // Update notes display
      this.gridUI.showCandidates(this.userNotes);
      // Save to undo
      this.undoStack.push({ row: r, col: c, type: 'note', val, hadNote });
      document.getElementById('btn-undo').disabled = false;
      this._persist();
      return;
    }

    // Normal mode: place value
    this.undoStack.push({ row: r, col: c, prevVal: oldVal, newVal: val });
    document.getElementById('btn-undo').disabled = false;

    // Clear user notes for this cell when value is placed
    if (val !== 0 && this.userNotes[r]) {
      this.userNotes[r][c] = new Set();
      // Also remove this value from notes in same row, col, box
      for (let i = 0; i < 9; i++) {
        this.userNotes[r][i].delete(val);
        this.userNotes[i][c].delete(val);
      }
      const br = Math.floor(r / 3) * 3, bc = Math.floor(c / 3) * 3;
      for (let i = br; i < br + 3; i++)
        for (let j = bc; j < bc + 3; j++)
          this.userNotes[i][j].delete(val);
    }

    // Update game bar
    if (this.gameMode) {
      this._updateGameBar();

      // Auto-check: if wrong, mark red
      if (val !== 0 && this.solution && this.solution[r][c] !== val) {
        this.errorCount++;
        this.gridUI.cells[r][c].classList.add('error-cell');
        document.getElementById('game-errors').textContent = `${this.errorCount}/3`;

        // Game over at 3 errors
        if (this.errorCount >= 3) {
          this._stopTimer();
          this.gridUI.disableEditing();
          this._endSavedGame();
          this._showToast(t('❌ Game Over! Too many errors.'), 'error');
          setTimeout(() => {
            if (confirm(t('Game Over! 3 errors reached.\n\nStart a new game?'))) {
              document.getElementById('btn-new').click();
            }
          }, 500);
          return;
        }
      }

      // Check if puzzle complete
      const grid = this.gridUI.getGrid();
      if (this.solver.isComplete(grid)) {
        if (this.solution && this._isCorrect(grid)) {
          this._finishWin();
          return;
        }
      }
      this._persist();
    }
  }

  _undo() {
    if (this.undoStack.length === 0) return;
    const move = this.undoStack.pop();
    const { row, col, prevVal } = move;

    if (move.type === 'note') {
      const notes = this.userNotes[row][col];
      if (move.hadNote) notes.add(move.val);
      else notes.delete(move.val);
      this.gridUI.showCandidates(this.userNotes);
    } else {
      this.gridUI.setValue(row, col, prevVal, false);
    }

    this.gridUI.clearHighlights();

    if (this.undoStack.length === 0) {
      document.getElementById('btn-undo').disabled = true;
    }
    if (this.gameMode) {
      this._updateGameBar();
      this._persist();
    }
  }

  _checkErrors() {
    if (!this.puzzleLoaded) return;

    const grid = this.gridUI.getGrid();
    const originals = this.gridUI.getOriginals();
    let errorFound = false;
    const highlights = [];

    if (this.solution) {
      // Game mode — check against solution
      for (let r = 0; r < 9; r++) {
        for (let c = 0; c < 9; c++) {
          if (originals.has(`${r},${c}`)) continue;
          if (grid[r][c] !== 0 && grid[r][c] !== this.solution[r][c]) {
            highlights.push({ row: r, col: c, color: 'warning' });
            errorFound = true;
          }
        }
      }
    } else {
      // Solver mode — check for conflicts
      for (let r = 0; r < 9; r++) {
        for (let c = 0; c < 9; c++) {
          if (grid[r][c] === 0) continue;
          const v = grid[r][c];
          // Check row
          for (let i = 0; i < 9; i++) {
            if (i !== c && grid[r][i] === v) {
              highlights.push({ row: r, col: c, color: 'warning' });
              errorFound = true;
              break;
            }
          }
        }
      }
    }

    if (errorFound) {
      this.gridUI.highlightCells(highlights);
      this.errorCount += highlights.length;
      this._showToast(t('Found {count} error(s)!', { count: highlights.length }), 'error');
    } else {
      this._showToast(t('✅ No errors found!'), 'success');
    }
    if (this.gameMode) this._updateGameBar();
  }

  _isCorrect(grid) {
    if (!this.solution) return true;
    for (let r = 0; r < 9; r++)
      for (let c = 0; c < 9; c++)
        if (grid[r][c] !== this.solution[r][c]) return false;
    return true;
  }

  /* ── Timer ─────────────────────────────────── */
  _startTimer(fromSeconds = 0) {
    this._stopTimer();
    this.timerSeconds = fromSeconds;
    this._updateTimerDisplay();
    this.timerInterval = setInterval(() => {
      // The clock only runs while the board is on screen.
      if (document.visibilityState === 'hidden') return;
      this.timerSeconds++;
      this._updateTimerDisplay();
      if (this.timerSeconds % 10 === 0) this._persist();
    }, 1000);
  }

  _stopTimer() {
    if (this.timerInterval) {
      clearInterval(this.timerInterval);
      this.timerInterval = null;
    }
  }

  _updateTimerDisplay() {
    const mins = Math.floor(this.timerSeconds / 60);
    const secs = this.timerSeconds % 60;
    document.getElementById('game-timer').textContent = `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }

  _updateGameBar() {
    document.getElementById('game-errors').textContent = `${this.errorCount}/3`;
  }

  _toggleEdit() {
    const btn = document.getElementById('btn-edit-toggle');
    if (this.gridUI.editing) {
      const wasScanReview = this.gridUI.editAll;
      this.gridUI.editAll = false;
      this.gridUI.disableEditing();
      this.gridUI.lockAsOriginals();
      btn.querySelector('.tool-icon').textContent = '✏️';
      btn.querySelector('.tool-label').textContent = t('Edit');
      btn.classList.remove('active');

      // If coming from scan review, initialize game mode
      if (wasScanReview) {
        btn.classList.add('hidden'); // Hide Edit button after confirm
        const grid = this.gridUI.getGrid();
        this.solution = this.solver.solveComplete(grid);
        this.gameMode = true;
        this.undoStack = [];
        this.errorCount = 0;
        this.notesMode = false;
        this.userNotes = Array.from({ length: 9 }, () => Array.from({ length: 9 }, () => new Set()));
        this.gridUI.enableEditing();

        this.difficulty = 'scanned';
        this.isDaily = false;
        this.gameDay = localDay();
        this.gameFinished = false;
        this._showDifficulty();
        document.getElementById('game-errors').textContent = '0/3';
        this._startTimer();
        this._updateGameBar();
        this._persist();
        this._showToast(t('Puzzle confirmed! Good luck! 🎯'), 'success');
      }
    } else {
      this.gridUI.enableEditing();
      btn.querySelector('.tool-icon').textContent = '✏️';
      btn.querySelector('.tool-label').textContent = t('Editing...');
      btn.classList.add('active');
    }
  }

  _toggleCandidates() {
    const btn = document.getElementById('btn-candidates');
    if (this.gameMode) {
      this.notesMode = !this.notesMode;
      btn.classList.toggle('active', this.notesMode);
      if (this.notesMode) {
        this._showToast(t('Notes mode ON'), 'info');
      }
      this.gridUI.showCandidates(this.userNotes);
    } else {
      if (btn.classList.contains('active')) {
        btn.classList.remove('active');
        this.gridUI._render();
      } else {
        btn.classList.add('active');
        this._showCandidatesWithEliminations();
      }
    }
  }

  /**
   * Calculate and display candidates with solver's tracked eliminations applied
   */
  _showCandidatesWithEliminations() {
    const grid = this.gridUI.getGrid();
    const cands = this.candidateManager.calculate(grid);
    // Apply solver's tracked eliminations (from pointing pairs etc.)
    this.solver._applyEliminations(cands, grid);
    this.gridUI.showCandidates(cands);
    // Activate the candidates button to show it's on
    document.getElementById('btn-candidates').classList.add('active');
  }

  /* ── Hint Display ───────────────────────────── */
  _renderHint(step) { /* handled by _renderSubStep */ }

  _navHint(dir) {
    if (!this.currentSubSteps) return;
    const newIdx = this.currentSubStepIndex + dir;
    if (newIdx < 0 || newIdx >= this.currentSubSteps.length) return;
    this.currentSubStepIndex = newIdx;
    this._renderSubStep();
  }

  /* ── Screens ───────────────────────────────── */
  _showScreen(name) {
    document.getElementById('home-screen').classList.toggle('hidden', name !== 'home');
    document.getElementById('game-screen').classList.toggle('hidden', name !== 'game');
  }

  _updateUI() {
    const btns = ['btn-next-step', 'btn-solve-all', 'btn-clear', 'btn-edit-toggle', 'btn-candidates', 'btn-check', 'btn-erase'];
    btns.forEach(id => {
      const el = document.getElementById(id);
      if (el) el.disabled = !this.puzzleLoaded;
    });
    document.getElementById('btn-undo').disabled = this.undoStack.length === 0;
  }

  /* ── Loading Overlay ────────────────────────── */
  _showLoading(msg) {
    const overlay = document.getElementById('loading-overlay');
    document.getElementById('loading-text').textContent = msg;
    overlay.classList.remove('hidden');
  }
  _hideLoading() {
    document.getElementById('loading-overlay').classList.add('hidden');
  }

  /* ── Modal ──────────────────────────────────── */
  _showModal() {
    document.getElementById('confirm-modal').classList.remove('hidden');
  }
  _hideModal() {
    document.getElementById('confirm-modal').classList.add('hidden');
  }

  /* ── Toast ──────────────────────────────────── */
  _showToast(msg, type = 'info') {
    const toast = document.getElementById('toast');
    const text = document.getElementById('toast-text');
    toast.className = 'toast';
    text.textContent = msg;
    toast.classList.remove('hidden');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => toast.classList.add('hidden'), 5000);
  }
  _hideToast() {
    document.getElementById('toast').classList.add('hidden');
  }
}

// Boot
document.addEventListener('DOMContentLoaded', () => {
  window.app = new App();
});
