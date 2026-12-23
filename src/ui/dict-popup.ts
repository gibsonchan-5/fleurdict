/**
 * FleurDict - Dictionary Popup
 * Floating panel that shows dictionary results
 */

import { Plugin, setIcon } from 'obsidian';
import { DictionaryEntry, DictionaryResult, FleurDictSettings } from '../types';
import { DictionaryEngine } from '../core/dictionary-engine';
import { escapeHtml } from '../utils/helpers';

/**
 * Popup callback options
 */
export interface DictPopupOptions {
  x: number;
  y: number;
  isPhrase: boolean;
  onAddToWordbook?: () => void;
  onAIDetail?: () => void;
  onClose?: () => void;
  /**
   * 强制使用 x/y 贴点定位（positionPopup 的 selection 模式），忽略用户拖拽后
   * 记忆的弹窗位置。宿主插件（fleur-epub 查词桥接）按选区位置弹窗时使用，
   * 避免弹窗落到上一次拖拽保存的旧位置。
   */
  forcePosition?: boolean;
}

/**
 * Controls inside the popup that must never start a drag session.
 * `[role="button"]` covers the pronounce icon, which is a span, not a <button>.
 */
const NO_DRAG_SELECTOR = [
  'button',
  'a',
  'input',
  'textarea',
  'select',
  '[role="button"]',
  '[contenteditable="true"]',
  '.fleurdict-close-btn',
  '.fleurdict-resize-handle',
  '.fleurdict-play-icon',
].join(', ');

/** Pointer movement (px, manhattan) required before a mousedown counts as a drag. */
const DRAG_THRESHOLD_PX = 4;

/**
 * Dictionary popup - floating panel
 */
export class DictPopup {
  private plugin: Plugin;
  private settings: FleurDictSettings;
  private dictEngine: DictionaryEngine;
  private container: HTMLElement | null = null;
  private listeners: AbortController | null = null;
  private audio: HTMLAudioElement | null = null;
  private visible: boolean = false;

  // Drag state
  private dragStartX = 0;
  private dragStartY = 0;
  private containerStartLeft = 0;
  private containerStartTop = 0;
  private isDragging = false;

  // Bidirectional resize state (bottom-right corner)
  private resizeStartX = 0;
  private resizeStartY = 0;
  private containerStartWidth = 0;
  private containerStartHeight = 0;
  private isResizing = false;

  constructor(plugin: Plugin, settings: FleurDictSettings, dictEngine: DictionaryEngine) {
    this.plugin = plugin;
    this.settings = settings;
    this.dictEngine = dictEngine;
  }

  /**
   * Save popup position and size to settings
   */
  private async savePopupRect(): Promise<void> {
    if (!this.container) return;
    const left = parseInt(this.container.style.left || '0', 10);
    const top = parseInt(this.container.style.top || '0', 10);
    const width = this.container.offsetWidth;
    const height = this.container.offsetHeight;
    this.settings.popupLeft = left;
    this.settings.popupTop = top;
    this.settings.popupWidth = width;
    this.settings.popupHeight = height;
    try {
      await (this.plugin as any).saveSettings?.();
    } catch {
      // Silently fail — not critical
    }
  }

  /**
   * Setup drag handlers — header and footer are draggable.
   * Document-level mousemove/mouseup are registered per-drag (on mousedown)
   * and cleaned up on mouseup, so every drag attempt works.
   */
  private setupDrag(): void {
    if (!this.container) return;

    this.container.addEventListener('mousedown', (e) => {
      const target = e.target as HTMLElement;

      // Never start a drag from a control inside the popup.
      // The pronounce icon is a <span role="button">, so matching only
      // button/a/input/textarea treated a click on it as a drag; the drag
      // "ended" on mouseup and persisted geometry, which cascaded into
      // saveSettings() -> handler updateSettings() and tore the popup down.
      if (e.button !== 0 || target.closest(NO_DRAG_SELECTOR) || target.closest('.fleurdict-popup-body')) return;

      e.preventDefault();
      // A drag only begins once the pointer actually moves (see threshold below).
      this.isDragging = false;
      this.dragStartX = e.clientX;
      this.dragStartY = e.clientY;
      this.containerStartLeft = parseInt(this.container!.style.left || '0', 10);
      this.containerStartTop = parseInt(this.container!.style.top || '0', 10);

      // Register document-level handlers for this drag session only
      const onDragMove = (moveEvent: MouseEvent) => {
        if (!this.container) return;
        if (!this.isDragging) {
          // Movement threshold: a plain click (no movement) is not a drag.
          const moved = Math.abs(moveEvent.clientX - this.dragStartX)
            + Math.abs(moveEvent.clientY - this.dragStartY);
          if (moved < DRAG_THRESHOLD_PX) return;
          this.isDragging = true;
          document.body.classList.add('fleurdict-dragging');
        }
        const dx = moveEvent.clientX - this.dragStartX;
        const dy = moveEvent.clientY - this.dragStartY;
        this.container.style.setProperty('left', `${this.containerStartLeft + dx}px`);
        this.container.style.setProperty('top', `${this.containerStartTop + dy}px`);
      };

      const onDragUp = () => {
        document.removeEventListener('mousemove', onDragMove);
        document.removeEventListener('mouseup', onDragUp);
        document.body.classList.remove('fleurdict-dragging');
        // Persist geometry only when the popup actually moved — otherwise every
        // click inside the popup would write settings.
        if (this.isDragging) {
          this.isDragging = false;
          this.keepInView();
          this.savePopupRect();
        }
      };

      const signal = this.listeners?.signal;
      document.addEventListener('mousemove', onDragMove, { signal });
      document.addEventListener('mouseup', onDragUp, { signal });
    });
  }

  /**
   * Setup bidirectional resize handle at bottom-right corner
   */
  private setupResize(): void {
    if (!this.container) return;

    const resizeHandle = document.createElement('div');
    resizeHandle.addClass('fleurdict-resize-handle');
    this.container.appendChild(resizeHandle);

    resizeHandle.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.isResizing = true;
      this.resizeStartX = e.clientX;
      this.resizeStartY = e.clientY;
      this.containerStartWidth = this.container!.offsetWidth;
      this.containerStartHeight = this.container!.offsetHeight;

      const onResizeMove = (moveEvent: MouseEvent) => {
        if (!this.isResizing || !this.container) return;
        const dx = moveEvent.clientX - this.resizeStartX;
        const dy = moveEvent.clientY - this.resizeStartY;
        const newWidth = Math.max(290, this.containerStartWidth + dx);
        const newHeight = Math.max(300, this.containerStartHeight + dy);
        this.container.style.setProperty('width', `${newWidth}px`);
        this.container.style.setProperty('height', `${newHeight}px`);
      };

      const onResizeUp = () => {
        if (this.isResizing) {
          this.isResizing = false;
          document.removeEventListener('mousemove', onResizeMove);
          document.removeEventListener('mouseup', onResizeUp);
          this.keepInView();
          this.savePopupRect();
        }
      };

      const signal = this.listeners?.signal;
      document.addEventListener('mousemove', onResizeMove, { signal });
      document.addEventListener('mouseup', onResizeUp, { signal });
    });
  }

  /**
   * Show the popup with dictionary results
   */
  show(word: string, results: DictionaryResult[], options: DictPopupOptions): void {
    // Always remove old DOM first to prevent duplicates
    this.close();
    this.createPopup(word, results, options);
    this.keepInView();
    this.watchPopup();
    this.visible = true;
  }

  /**
   * Update popup content without recreating container (prevents flicker)
   */
  updateResults(word: string, results: DictionaryResult[], options: DictPopupOptions): void {
    if (!this.container || !this.visible) {
      // Container doesn't exist or not visible, fall back to show()
      this.show(word, results, options);
      return;
    }

    // Find the body container
    const body = this.container.querySelector('.fleurdict-popup-body') as HTMLElement;
    if (!body) {
      // Body container not found, fall back to show()
      this.show(word, results, options);
      return;
    }

    // Update header with phonetics
    const header = this.buildHeader(word, results);
    const oldHeader = this.container.querySelector('.fleurdict-popup-header');
    if (oldHeader) {
      oldHeader.replaceWith(header);
    }

    // Update body with definitions
    const newBody = this.buildBody(word, results);
    body.replaceWith(newBody);

    this.keepInView();
  }

  /**
   * Show error state
   */
  showError(word: string, message: string): void {
    this.close();
    this.createErrorPopup(word, message);
    this.keepInView();
    this.watchPopup();
    this.visible = true;
  }

  /**
   * Check if popup is visible
   */
  isVisible(): boolean {
    return this.visible;
  }

  /**
   * Check if an element is inside the popup
   */
  containsElement(el: HTMLElement): boolean {
    if (!this.container) return false;
    return this.container.contains(el);
  }

  /**
   * Close the popup
   */
  close(): void {
    if (this.audio) {
      this.audio.pause();
      this.audio = null;
    }
    if (this.container) {
      this.container.remove();
      this.container = null;
    }
    if (this.isDragging) document.body.classList.remove('fleurdict-dragging');
    this.isDragging = this.isResizing = false;
    this.listeners?.abort();
    this.listeners = null;
    this.visible = false;
  }

  // Keep the editor hit-testable. A click outside closes the panel without
  // consuming the first click of the next double-click or selection.
  private watchPopup(): void {
    if (!this.container) return;
    this.listeners = new AbortController();
    const { signal } = this.listeners;
    document.addEventListener('mousedown', (event) => {
      if (!this.container?.contains(event.target as Node)) this.close();
    }, { capture: true, signal });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') this.close();
    }, { signal });
    window.addEventListener('resize', () => this.keepInView(), { signal });

    // Let Chromium handle wheel and touch inertia over the body. Over fixed
    // controls route only vertical wheel motion, preserving pinch zoom.
    this.container.addEventListener('wheel', (event) => {
      if (event.ctrlKey || !event.deltaY || event.defaultPrevented) return;
      const body = this.container?.querySelector<HTMLElement>('.fleurdict-popup-body');
      if (!body || body.contains(event.target as Node) || body.scrollHeight <= body.clientHeight) return;
      const unit = event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? body.clientHeight
        : event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1;
      event.preventDefault();
      body.scrollTop += event.deltaY * unit;
    }, { passive: false, signal });
  }

  private keepInView(): void {
    if (!this.container) return;
    const { offsetWidth, offsetHeight, offsetLeft, offsetTop, style } = this.container;
    const clamp = (value: number, limit: number) => Math.max(16, Math.min(value, limit - 16));
    style.left = `${clamp(offsetLeft, window.innerWidth - offsetWidth)}px`;
    style.top = `${clamp(offsetTop, window.innerHeight - offsetHeight)}px`;
  }

  /**
   * Create the main popup container
   */
  private createPopup(word: string, results: DictionaryResult[], options: DictPopupOptions): void {
    this.container = document.createElement('div');
    this.container.addClass('fleurdict-popup');

    // Build content
    const content = document.createElement('div');
    content.addClass('fleurdict-popup-content');

    // Header
    const header = this.buildHeader(word, results);
    content.appendChild(header);

    // Body - meanings
    const body = this.buildBody(word, results);
    content.appendChild(body);

    // Footer - action buttons
    const footer = this.buildFooter(options);
    content.appendChild(footer);

    this.container.appendChild(content);

    // Position and add to DOM
    document.body.appendChild(this.container);

    const { popupWidth, popupHeight, popupPosition, popupLeft, popupTop } = this.settings;
    if (popupWidth > 0) this.container.style.width = `${popupWidth}px`;
    if (popupHeight && popupHeight > 0) this.container.style.height = `${Math.max(300, popupHeight)}px`;
    if (!options.forcePosition && popupPosition === 'saved' && popupLeft != null && popupTop != null) {
      this.container.style.left = `${popupLeft}px`;
      this.container.style.top = `${popupTop}px`;
    } else {
      this.positionPopup(options.x, options.y, options.forcePosition);
    }

    // Setup drag handlers
    this.setupDrag();
    
    // Setup resize handle (bottom-right corner, bidirectional)
    this.setupResize();

    // Keep clicks on popup controls local to the popup.
    this.container.addEventListener('click', (e) => {
      e.stopPropagation();
    });
  }

  /**
   * Create error popup
   */
  private createErrorPopup(word: string, message: string): void {
    this.container = document.createElement('div');
    this.container.addClass('fleurdict-popup');

    const content = document.createElement('div');
    content.addClass('fleurdict-popup-content');

    const header = document.createElement('div');
    header.addClass('fleurdict-popup-header');
    const wordEl = document.createElement('span');
    wordEl.addClass('fleurdict-word');
    wordEl.textContent = word;
    const errorLabel = document.createElement('span');
    errorLabel.addClass('fleurdict-error');
    errorLabel.textContent = '未找到释义';
    header.appendChild(wordEl);
    header.appendChild(errorLabel);

    const body = document.createElement('div');
    body.addClass('fleurdict-popup-body');
    const errorMsg = document.createElement('p');
    errorMsg.addClass('fleurdict-error-message');
    errorMsg.textContent = message;
    body.appendChild(errorMsg);

    content.appendChild(header);
    content.appendChild(body);

    this.container.appendChild(content);
    document.body.appendChild(this.container);
    this.positionPopup(window.innerWidth / 2, window.innerHeight / 2);
  }

  /**
   * Build popup header (word on top, phonetics below)
   */
  private buildHeader(word: string, results: DictionaryResult[]): HTMLElement {
    const header = document.createElement('div');
    header.addClass('fleurdict-popup-header');

    // Top row: word + close button
    const topRow = document.createElement('div');
    topRow.addClass('fleurdict-header-top');

    const wordEl = document.createElement('span');
    wordEl.addClass('fleurdict-word');
    wordEl.textContent = word;
    topRow.appendChild(wordEl);

    const closeBtn = document.createElement('button');
    closeBtn.addClass('fleurdict-close-btn');
    closeBtn.setText('×');
    closeBtn.addEventListener('click', () => {
      this.close();
    });
    topRow.appendChild(closeBtn);

    header.appendChild(topRow);

    // Bottom: phonetics — each on its own line, aligned with word
    const firstEntry = results[0]?.entries[0];
    if (firstEntry && this.settings.showPhonetic && firstEntry.phonetics.length > 0) {
      header.addClass('has-phonetics');
      const phoneticsContainer = document.createElement('div');
      phoneticsContainer.addClass('fleurdict-phonetics-col');

      for (const phonetic of firstEntry.phonetics) {
        const phoneticItem = document.createElement('div');
        phoneticItem.addClass('fleurdict-phonetic-item');

        if (phonetic.text) {
          // Label: 英 or 美
          const label = document.createElement('span');
          label.addClass('fleurdict-phonetic-badge');
          label.textContent = phonetic.text.startsWith('英') ? '英' : '美';
          phoneticItem.appendChild(label);

          // IPA text
          const ipaText = phonetic.text.replace(/^[英美]\s*/, '');
          const ipa = document.createElement('span');
          ipa.addClass('fleurdict-phonetic-ipa');
          ipa.textContent = ipaText;
          phoneticItem.appendChild(ipa);

          if (this.settings.showAudioButton && phonetic.audio) {
            // Speaker icon
            const iconBtn = document.createElement('span');
            iconBtn.addClass('fleurdict-play-icon');
            iconBtn.setAttribute('role', 'button');
            iconBtn.setAttribute('aria-label', phonetic.text.startsWith('英') ? '英式发音' : '美式发音');
            setIcon(iconBtn, 'volume-2');
            iconBtn.addEventListener('click', (e) => {
              e.stopPropagation();
              this.playAudio(word, phonetic.audio);
            });
            phoneticItem.appendChild(iconBtn);
          }
        }

        phoneticsContainer.appendChild(phoneticItem);
      }

      header.appendChild(phoneticsContainer);
    }

    return header;
  }

  /**
   * Build popup body (meanings and definitions)
   */
  private buildBody(word: string, results: DictionaryResult[]): HTMLElement {
    const body = document.createElement('div');
    body.addClass('fleurdict-popup-body');

    if (results.length === 0 || results[0].entries.length === 0) {
      const noResult = document.createElement('p');
      noResult.addClass('fleurdict-no-result');
      noResult.setText('暂无释义');
      body.appendChild(noResult);
      return body;
    }

    // Process ALL entries from ALL results to show complete definitions
    let totalShown = 0;
    const maxPosSections = 6; // Show up to 6 part-of-speech sections

    for (const result of results) {
      if (totalShown >= maxPosSections) break;

      for (const entry of result.entries) {
        if (totalShown >= maxPosSections) break;

        for (const meaning of entry.meanings) {
          if (totalShown >= maxPosSections) break;

          // Part of speech section
          const posSection = document.createElement('div');
          posSection.addClass('fleurdict-pos-section');

          const posLabel = document.createElement('div');
          posLabel.addClass('fleurdict-pos-label');
          posLabel.textContent = this.translatePOS(meaning.partOfSpeech);
          posSection.appendChild(posLabel);

          // Definitions list
          // Use ol only when multiple definitions; use div (no number) when only one
          const defs = meaning.definitions.slice(0, 10);
          if (defs.length <= 1) {
            // Single definition — no numbering
            for (const def of defs) {
              const defItem = document.createElement('div');
              defItem.addClass('fleurdict-def-item');

              const defText = document.createElement('span');
              defText.addClass('fleurdict-def-text');
              defText.textContent = def.definition;
              defItem.appendChild(defText);

              if (this.settings.showExamples && def.example) {
                const exampleEl = document.createElement('div');
                exampleEl.addClass('fleurdict-example');
                exampleEl.textContent = def.example;
                defItem.appendChild(exampleEl);
              }

              posSection.appendChild(defItem);
            }
          } else {
            // Multiple definitions — numbered
            const defList = document.createElement('ol');
            defList.addClass('fleurdict-def-list');

            for (const def of defs) {
              const defItem = document.createElement('li');
              defItem.addClass('fleurdict-def-item');

              const defText = document.createElement('span');
              defText.addClass('fleurdict-def-text');
              defText.textContent = def.definition;
              defItem.appendChild(defText);

              if (this.settings.showExamples && def.example) {
                const exampleEl = document.createElement('div');
                exampleEl.addClass('fleurdict-example');
                exampleEl.textContent = def.example;
                defItem.appendChild(exampleEl);
              }

            defList.appendChild(defItem);
          }

          posSection.appendChild(defList);
        }

          // Synonyms
          if (meaning.synonyms?.length) {
            const synSection = document.createElement('div');
            synSection.addClass('fleurdict-synonyms');

            const synLabel = document.createElement('span');
            synLabel.addClass('fleurdict-syn-label');
            synLabel.textContent = '同义词：';
            synSection.appendChild(synLabel);

            const synWords = meaning.synonyms.slice(0, 8).join(', ');
            const synText = document.createElement('span');
            synText.addClass('fleurdict-syn-text');
            synText.textContent = synWords;
            synSection.appendChild(synText);

            posSection.appendChild(synSection);
          }

          body.appendChild(posSection);
          totalShown++;
        }
      }
    }

    return body;
  }

  /**
   * Build popup footer (action buttons)
   */
  private buildFooter(options: DictPopupOptions): HTMLElement {
    const footer = document.createElement('div');
    footer.addClass('fleurdict-popup-footer');

    // AI Detail button
    if (this.settings.showAIDetailButton) {
      const aiBtn = document.createElement('button');
      aiBtn.addClass('fleurdict-action-btn');
      aiBtn.addClass('fleurdict-ai-btn');
      aiBtn.setText('✨ AI 详解');
      aiBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (options.onAIDetail) {
          options.onAIDetail();
        }
        this.close();
      });
      footer.appendChild(aiBtn);
    }

    // Add to wordbook button
    if (this.settings.showAddToWordbookButton) {
      const addBtn = document.createElement('button');
      addBtn.addClass('fleurdict-action-btn');
      addBtn.addClass('fleurdict-add-btn');
      addBtn.setText('+ 加入生词本');
      addBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (options.onAddToWordbook) {
          options.onAddToWordbook();
        }
        // Show feedback
        addBtn.textContent = '✓ 已添加';
        addBtn.addClass('fleurdict-added');
        setTimeout(() => {
          if (!this.visible) return; // Skip if popup already closed
          addBtn.setText('+ 加入生词本');
          addBtn.removeClass('fleurdict-added');
        }, 2000);
      });
      footer.appendChild(addBtn);
    }

    return footer;
  }

  /**
   * Position the popup near the cursor
   */
  private positionPopup(x: number, y: number, forcePosition = false): void {
    if (!this.container) return;

    // Use the actual rendered width of the popup (CSS-controlled), not the settings value
    const popupWidth = this.container.offsetWidth;
    const popupHeight = this.container.offsetHeight;
    const windowWidth = window.innerWidth;
    const windowHeight = window.innerHeight;
    const margin = 16;

    let left: number;
    let top: number;

    if (forcePosition || this.settings.popupPosition === 'selection' || this.settings.popupPosition === 'saved') {
      left = x - popupWidth / 2;
      top = y + 10;

      if (top + popupHeight > windowHeight - margin) {
        top = y - popupHeight - 10;
        // If neither side fits vertically, keep the word clear when possible.
        if (top < margin) {
          if (x + popupWidth + 10 <= windowWidth - margin) left = x + 10;
          else if (x - popupWidth - 10 >= margin) left = x - popupWidth - 10;
          top = y - popupHeight / 2;
        }
      }
    } else if (this.settings.popupPosition === 'right') {
      left = windowWidth - popupWidth - margin;
      top = margin;
    } else {
      left = (windowWidth - popupWidth) / 2;
      top = margin;
    }

    this.container.style.setProperty('left', `${left}px`);
    this.container.style.setProperty('top', `${top}px`);
  }

  /**
   * Play audio — prefer API URL, fallback to Speech Synthesis
   */
  private playAudio(word: string, audioUrl?: string | null): void {
    if (audioUrl && audioUrl.length > 0) {
      // Play the API-provided audio
      if (this.audio) {
        this.audio.pause();
      }
      this.audio = new Audio(audioUrl);
      this.audio.play().catch((e) => {
        console.warn('FleurDict: Audio playback failed:', e);
      });
    } else {
      // Fallback: use browser's Speech Synthesis API
      this.speak(word);
    }
  }

  /**
   * Speak a word using the browser's Speech Synthesis API
   */
  private speak(word: string): void {
    if (!('speechSynthesis' in window)) {
      console.warn('FleurDict: Speech Synthesis not supported');
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(word);
    utterance.lang = 'en-US';
    utterance.rate = 0.9;
    window.speechSynthesis.speak(utterance);
  }

  /**
   * Translate part of speech to Chinese
   */
  private translatePOS(pos: string): string {
    const posMap: Record<string, string> = {
      noun: 'n. 名词',
      verb: 'v. 动词',
      adjective: 'adj. 形容词',
      adverb: 'adv. 副词',
      pronoun: 'pron. 代词',
      preposition: 'prep. 介词',
      conjunction: 'conj. 连词',
      interjection: 'interj. 感叹词',
      determiner: 'det. 限定词',
      article: 'art. 冠词',
      exclamation: 'excl. 感叹词',
    };
    return posMap[pos] || pos;
  }
}
