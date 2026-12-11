// src/content/shortcut-manager.js

export class ShortcutManager {
  /**
   * @param {import('./index.js').YouTubeLearningAssistantApp} app
   */
  constructor(app) {
    this.app = app;
    this.boundHandler = this.handleKeyDown.bind(this);

    // =========================================================
    // SHORTCUT REGISTRY: Add new shortcuts here!
    // =========================================================
    this.shortcuts = [
      {
        id: 'toggle-bar',
        name: 'Toggle Assistant Bar',
        key: 'o',
        alt: true,
        action: () => this.app.uiManager.toggleBar()
      },
      {
        id: 'toggle-vocab',
        name: 'Toggle Vocabulary Drawer',
        key: ';',
        alt: true,
        action: () => this.app.uiManager.toggleVocabularyDrawer()
      },
      {
        id: 'toggle-vocab-v',
        name: 'Toggle Vocabulary Drawer (Alt+V)',
        key: 'v',
        alt: true,
        action: () => this.app.uiManager.toggleVocabularyDrawer()
      },
      {
        id: 'quiz-now',
        name: 'Trigger Activity Immediately',
        key: 'q',
        alt: true,
        action: () => this.app.handleManualTriggerActivity()
      },
      {
        id: 'listen-write',
        name: 'Listen & Write Practice',
        key: 'l',
        alt: true,
        action: () => {
          if (typeof this.app.uiManager.toggleListeningPractice === 'function') {
            this.app.uiManager.toggleListeningPractice();
          } else {
            this.app.uiManager.callbacks.onStartListeningPractice();
          }
        }
      },
      {
        id: 'toggle-settings',
        name: 'Toggle Settings',
        key: 's',
        alt: true,
        action: () => {
          if (this.app.uiManager.activePanel === 'settings') {
            this.app.uiManager.closeOverlay();
          } else {
            this.app.uiManager.showSettingsDrawer();
          }
        }
      },
      {
        id: 'toggle-dashboard',
        name: 'Toggle Progress Dashboard',
        key: 'p',
        alt: true,
        action: () => {
          if (this.app.uiManager.activePanel === 'dashboard') {
            this.app.uiManager.closeOverlay();
          } else {
            this.app.uiManager.showDashboardDrawer();
          }
        }
      },
      {
        id: 'toggle-ai',
        name: 'Enable/Disable AI Tutor',
        key: 'a',
        alt: true,
        action: () => {
          const isEnabled = this.app.uiManager.settings.enabled !== false;
          const nextEnabled = !isEnabled;
          this.app.uiManager.settings.enabled = nextEnabled;
          this.app.uiManager.callbacks.onSaveSettings({ enabled: nextEnabled });
          this.app.uiManager.setStatus(
            nextEnabled ? 'Active' : 'Paused',
            nextEnabled ? 'ready' : 'disabled'
          );
        }
      },
      {
        id: 'toggle-dual-subs',
        name: 'Toggle Dual Subtitles',
        key: 'd',
        alt: true,
        action: () => {
          const nextDual = this.app.uiManager.settings.enableDualSubtitles === false;
          this.app.uiManager.settings.enableDualSubtitles = nextDual;
          this.app.uiManager.renderDedicatedBar();
          this.app.uiManager.callbacks.onSaveSettings({ enableDualSubtitles: nextDual });
        }
      },
      {
        id: 'toggle-collapse',
        name: 'Toggle Bar Collapse',
        key: 'c',
        alt: true,
        action: () => {
          this.app.uiManager.barCollapsed = !this.app.uiManager.barCollapsed;
          this.app.uiManager.renderDedicatedBar();
        }
      },
      {
        id: 'hide-video',
        name: 'Hide / Show Video (audio only)',
        key: 'h',
        alt: true,
        action: () => {
          if (typeof this.app.uiManager.callbacks.onToggleHideVideo === 'function') {
            this.app.uiManager.callbacks.onToggleHideVideo();
          }
        }
      }
    ];
  }

  getFocusedToggleAction(active) {
    if (!active) return null;

    // Main panel container focused directly
    if (active.id === 'yt-learn-dedicated-bar') {
      return () => this.app.uiManager.toggleBar();
    }

    // Vocab panel card focused directly
    if (active.classList?.contains('yt-learn-vocab-card')) {
      return () => this.app.uiManager.toggleVocabularyDrawer();
    }

    return null;
  }

  /**
   * Prevents triggering hotkeys when user is typing in a form or comment
   */
  isEditableTarget(target) {
    if (!target) return false;
    const tag = target.tagName;
    return (
      tag === 'INPUT' ||
      tag === 'TEXTAREA' ||
      tag === 'SELECT' ||
      Boolean(target.isContentEditable) ||
      Boolean(target.closest?.('#contenteditable-root, ytd-commentbox, #search-form'))
    );
  }

  handleKeyDown(e) {
    if (e.key === 'Enter' && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
      const active = document.activeElement;
      const action = this.getFocusedToggleAction(active);
      if (action) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        action();
        return;
      }
    }
    // Debug log to see any key press with Alt/Ctrl
    if (e.altKey || e.ctrlKey) {
      console.log('[YT-Learn Shortcut] Key detected:', {
        key: e.key,
        code: e.code,
        alt: e.altKey,
        ctrl: e.ctrlKey,
        shift: e.shiftKey,
        target: e.target?.tagName
      });
    }

    const inListeningOverlay =
      this.app?.uiManager?.activePanel === 'listening-practice';

    // 1. Guard against typing in input/comment boxes
    // Allow Alt+H (hide video) and Alt+L (toggle Listen & Write) even while typing in the listening overlay.
    if (this.isEditableTarget(e.target)) {
      const k = e.key ? e.key.toLowerCase() : '';
      const allowInListening =
        inListeningOverlay && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && (k === 'h' || k === 'l');
      if (!allowInListening) return;
    }

    // 2. Normalize key
    const pressedKey = e.key ? e.key.toLowerCase() : '';
    const pressedCode = e.code ? e.code.toLowerCase() : '';

    // When Listen & Write is open, Alt+S (play/pause) and Alt+P (play clip) belong to the overlay.
    if (inListeningOverlay && e.altKey && !e.ctrlKey && !e.metaKey && (pressedKey === 's' || pressedKey === 'p')) {
      return;
    }

    // 3. Find matching shortcut
    const match = this.shortcuts.find((s) => {
      const targetKey = s.key.toLowerCase();
      // Match by character (e.key) OR physical key code (e.code e.g. 'KeyO' or 'Semicolon')
      const keyMatches =
        targetKey === pressedKey ||
        (s.code && s.code.toLowerCase() === pressedCode) ||
        (targetKey.length === 1 && `key${targetKey}` === pressedCode) ||
        (targetKey === ';' && pressedCode === 'semicolon');

      const altMatches = Boolean(s.alt) === e.altKey;
      const ctrlMatches = Boolean(s.ctrl) === (e.ctrlKey || e.metaKey);
      const shiftMatches = Boolean(s.shift) === e.shiftKey;
      return keyMatches && altMatches && ctrlMatches && shiftMatches;
    });

    if (match) {
      console.log(`[YT-Learn Shortcut] Triggered shortcut: ${match.id} (${match.name})`);
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      try {
        match.action();
      } catch (err) {
        console.error(`[YT-Learn Shortcut] Error executing ${match.id}:`, err);
      }
    }
  }

  init() {
    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', this.boundHandler, true); // Capture phase
      console.log('[YT-Learn Shortcut] Initialized with registered shortcuts:', this.shortcuts);
    }
  }

  destroy() {
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', this.boundHandler, true);
    }
  }
}
