/**
 * FleurDict - Selection Handler
 * Markdown dictionary lookup
 */

import { MarkdownView } from 'obsidian';
import { EditorView } from '@codemirror/view';
import { FleurDictSettings } from '../types';
import { debugLog, logNetworkFailure } from '../core/debug';
import { DictionaryEngine } from '../core/dictionary-engine';
import { DictPopup } from '../ui/dict-popup';
import { isPhrase, normalizeWord } from '../utils/helpers';

/**
 * Selection handler for Markdown views
 */
export class SelectionHandler {
  private plugin: any;
  private settings: FleurDictSettings;
  private dictEngine: DictionaryEngine;
  private dictPopup: DictPopup;
  private requestId = 0;
  private dragStart?: { root: HTMLElement; x: number; y: number };

  private onMouseDown = (event: MouseEvent) => {
    this.dragStart = undefined;
    if (!(event.target instanceof Element) || event.target.closest('.fleurdict-popup')) return;
    // A later interaction wins even when the previous network request is slow.
    this.requestId++;
    if (!this.settings.autoLookup || event.button !== 0 || event.detail > 1 ||
        event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
    const root = this.markdownRoot(event.target);
    if (root) this.dragStart = { root, x: event.clientX, y: event.clientY };
  };

  private markdownRoot(target: Element): HTMLElement | null {
    if (target.closest('input, textarea, button, a, pre, code, .cm-inline-code, .HyperMD-codeblock, .textLayer, .markdown-embed, .metadata-container')) return null;
    return target.closest<HTMLElement>('.markdown-source-view .cm-content, .markdown-reading-view .markdown-preview-view');
  }

  private onMouseUp = (event: MouseEvent) => {
    const start = this.dragStart;
    this.dragStart = undefined;
    if (!start || !this.settings.autoLookup || event.button !== 0 || !(event.target instanceof Element)
        || this.markdownRoot(event.target) !== start.root
        || Math.hypot(event.clientX - start.x, event.clientY - start.y) < 4) return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount !== 1
        || !start.root.contains(sel.anchorNode) || !start.root.contains(sel.focusNode)) return;
    // CodeMirror may render only part of a long selection. Use its complete
    // editor selection for validation rather than sending a visible fragment.
    let text: string;
    if (start.root.matches('.cm-content')) {
      const view = EditorView.findFromDOM(start.root);
      if (!view || view.state.selection.ranges.length !== 1) return;
      const { from, to } = view.state.selection.main;
      if (to - from > 66) return;
      text = view.state.sliceDoc(from, to).trim();
    } else {
      text = sel.toString().trim();
    }
    if (text.length > 64 || !/^[a-z]+(?:['’-][a-z]+)*(?: +[a-z]+(?:['’-][a-z]+)*){0,2}$/i.test(text)) return;
    const range = sel.getRangeAt(0);
    if (range.cloneContents().querySelector('code, pre, a, .cm-inline-code, .HyperMD-codeblock')) return;
    const rect = range.getBoundingClientRect();
    void this.lookupWord(text, { x: rect.left + rect.width / 2, y: rect.bottom });
  };

  constructor(plugin: any, settings: FleurDictSettings, dictEngine: DictionaryEngine) {
    this.plugin = plugin;
    this.settings = settings;
    this.dictEngine = dictEngine;
    this.dictPopup = new DictPopup(plugin, settings, dictEngine);
  }

  register(): void {
    document.addEventListener('mousedown', this.onMouseDown, true);
    document.addEventListener('mouseup', this.onMouseUp, true);
  }

  unregister(): void {
    document.removeEventListener('mousedown', this.onMouseDown, true);
    document.removeEventListener('mouseup', this.onMouseUp, true);
    this.dragStart = undefined;
    this.closePopup();
  }

  updateSettings(settings: FleurDictSettings): void {
    this.settings = settings;
    // Keep a visible popup alive: settings are mutated in place, so the live
    // instance already sees the new values. Replacing it here orphaned the
    // on-screen panel (still in the DOM, no longer reachable by this handler),
    // and it used to fire on every saveSettings() — e.g. after dragging the
    // popup or clicking anything inside it.
    if (!this.dictPopup.isVisible()) {
      this.dictPopup = new DictPopup(this.plugin, settings, this.dictEngine);
    }
  }

  /**
   * Get current editor selection (CM6-compatible)
   */
  getSelection(): string | null {
    const activeView = this.plugin.app.workspace.getActiveViewOfType(MarkdownView);
    if (!activeView) return null;
    const sel = activeView.editor.getSelection();
    return sel && sel.trim() ? sel.trim() : null;
  }

  /**
   * Lookup a word - show popup with dictionary results
   */
  async lookupWord(word?: string, point?: { x: number; y: number }): Promise<void> {
    let queryWord: string | null | undefined = word;
    debugLog('FleurDict: lookupWord called with:', word);

    if (!queryWord) {
      queryWord = this.getSelection();
    }

    if (!queryWord) {
      debugLog('FleurDict: No word to lookup');
      return;
    }

    queryWord = queryWord.trim().toLowerCase();
    debugLog('FleurDict: Querying:', queryWord);

    if (!/[a-zA-Z]/.test(queryWord)) {
      debugLog('FleurDict: Not a valid word');
      return;
    }

    const id = ++this.requestId;
    const posX = point?.x ?? window.innerWidth / 2;
    const posY = point?.y ?? window.innerHeight / 2;

    try {
      const results = await this.dictEngine.query(queryWord);
      if (id !== this.requestId) return;
      debugLog('FleurDict: Query results:', results);

      if (results.length === 0 || results[0].entries.length === 0) {
        this.dictPopup.showError(queryWord, '未找到该单词的释义');
        return;
      }

      // Show popup with results directly (no intermediate empty state)
      this.dictPopup.show(queryWord, results, {
        x: posX,
        y: posY,
        isPhrase: isPhrase(queryWord),
        onAddToWordbook: () => {
          this.plugin.app.workspace.trigger('fleurdict:add-to-wordbook', queryWord);
        },
        onAIDetail: () => {
          // Close popup first to avoid overlap with AI modal
          this.dictPopup.close();
          // Small delay to ensure popup is hidden before modal opens
          setTimeout(() => {
            this.plugin.app.workspace.trigger('fleurdict:ai-detail', queryWord);
          }, 50);
        },
      });
      debugLog('FleurDict: Popup shown with results');
    } catch (error) {
      if (id !== this.requestId) return;
      logNetworkFailure('Dictionary lookup', error);
      this.dictPopup.showError(queryWord, '查询失败，请稍后重试');
    }
  }

  isPopupVisible(): boolean {
    return this.dictPopup.isVisible();
  }

  closePopup(): void {
    this.requestId++;
    this.dictPopup.close();
  }

  /**
   * 宿主插件（fleur-epub 查词桥接）调用：查询指定单词并在给定宿主坐标处弹窗。
   * 与 lookupWord 的区别：坐标由调用方提供（贴选区）、来源与按钮回调可覆盖、
   * 定位忽略拖拽记忆位置（forcePosition）。
   * 返回 true 表示弹窗已展示（含「未找到释义」错误窗）；false 表示未展示。
   */
  async lookupWordAt(
    word: string,
    x: number,
    y: number,
    opts?: {
      source?: 'youdao' | 'free-dict' | 'both';
      onAddToWordbook?: () => void;
      onAIDetail?: () => void;
    }
  ): Promise<boolean> {
    const queryWord = normalizeWord(word);
    if (!queryWord || !/[a-zA-Z]/.test(queryWord)) return false;
    const id = ++this.requestId;
    try {
      const results = await this.dictEngine.query(queryWord, opts?.source);
      if (id !== this.requestId) return false;
      if (!results.length || results[0].entries.length === 0) {
        this.dictPopup.showError(queryWord, '未找到该单词的释义');
        return true;
      }
      this.dictPopup.show(queryWord, results, {
        x,
        y,
        isPhrase: isPhrase(queryWord),
        forcePosition: true,
        // 回调兜底：宿主未覆盖时走与内置右键查词一致的默认行为（workspace 事件）
        onAddToWordbook: opts?.onAddToWordbook
          ?? (() => this.plugin.app.workspace.trigger('fleurdict:add-to-wordbook', queryWord)),
        onAIDetail: opts?.onAIDetail
          ?? (() => this.plugin.app.workspace.trigger('fleurdict:ai-detail', queryWord)),
      });
      return true;
    } catch (error) {
      logNetworkFailure('Host lookup', error);
      return false;
    }
  }
}
