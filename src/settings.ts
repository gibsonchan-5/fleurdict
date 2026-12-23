/**
 * FleurDict - Settings Tab
 * Plugin settings UI
 */

import { App, PluginSettingTab, Setting, Notice } from 'obsidian';
import type FleurDictPlugin from './main';

/**
 * FleurDict settings tab
 */
export class FleurDictSettingTab extends PluginSettingTab {
  plugin: FleurDictPlugin;

  // DOM control refs for AI settings (to sync on provider switch)
  private aiBaseUrlText: any;
  private aiModelText: any;
  private aiDetailPromptTextArea: any;

  constructor(app: App, plugin: FleurDictPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    this.containerEl.empty();
    const containerEl = this.containerEl.createDiv('fleurdict-settings');

    // =========================================================================
    // Section 1: Dictionary Sources
    // =========================================================================
    const dictSection = containerEl.createDiv('fleurdict-settings-section');
    new Setting(dictSection).setHeading().setName('词典源设置');

    dictSection.createEl('p', {
      text: '默认使用有道词典。选择“两者都用”后，有道无结果时会自动查询英文词典。',
      cls: 'fleurdict-settings-desc',
    });

    new Setting(dictSection)
      .setName('词典源')
      .setDesc('选择查词使用的词典源（推荐：有道词典，含中文释义）')
      .addDropdown((dropdown) =>
        dropdown
          .addOption('youdao', '有道词典（中文释义）')
          .addOption('free-dict', 'Free Dictionary API（英文释义）')
          .addOption('both', '两者都用（有道优先，无结果则英文）')
          .setValue(this.plugin.settings.dictionarySource)
          .onChange(async (value: 'youdao' | 'free-dict' | 'both') => {
            this.plugin.settings.dictionarySource = value;
            await this.plugin.saveSettings();
            new Notice(`词典源已切换为：${value === 'youdao' ? '有道词典' : value === 'free-dict' ? 'Free Dictionary' : '两者都用'}`);
          })
      );

    new Setting(dictSection)
      .setName('发音偏好')
      .setDesc('选择英式发音或美式发音作为默认播放口音（查词弹窗、闪卡复习均适用）')
      .addDropdown((dropdown) =>
        dropdown
          .addOption('uk', '英式发音 (UK)')
          .addOption('us', '美式发音 (US)')
          .setValue(this.plugin.settings.audioPreference || 'uk')
          .onChange(async (value: 'uk' | 'us') => {
            this.plugin.settings.audioPreference = value;
            await this.plugin.saveSettings();
            new Notice(`发音偏好已切换为：${value === 'uk' ? '英式发音' : '美式发音'}`);
          })
      );

    new Setting(dictSection)
      .setName('启用缓存')
      .setDesc('缓存在线词典查询结果，减少重复请求')
      .addToggle((toggle) => {
        toggle
          .setValue(this.plugin.settings.cacheEnabled)
          .onChange(async (value) => {
            this.plugin.settings.cacheEnabled = value;
            await this.plugin.saveSettings();
          });
      });

    new Setting(dictSection)
      .setName('缓存有效期')
      .setDesc('缓存数据的保留天数')
      .addSlider((slider) => {
        slider
          .setLimits(1, 30, 1)
          .setValue(this.plugin.settings.cacheDays)
          .setDynamicTooltip()
          .onChange(async (value) => {
            this.plugin.settings.cacheDays = value;
            await this.plugin.saveSettings();
          });
      });

    new Setting(dictSection)
      .setName('清除缓存')
      .setDesc('清除所有已缓存的词典数据')
      .addButton((button) => {
        button
          .setButtonText('清除')
          .setWarning()
          .onClick(async () => {
            this.plugin.dictEngine.clearCache();
            button.setButtonText('已清除 ✓');
            setTimeout(() => button.setButtonText('清除'), 2000);
          });
      });

    // =========================================================================
    // Section 2: Eudic Sync (欧路词典同步)
    // =========================================================================
    const eudicSection = containerEl.createDiv('fleurdict-settings-section');
    new Setting(eudicSection).setHeading().setName('欧路词典同步');

    eudicSection.createEl('p', {
      text: '将 Obsidian 生词本与欧路词典 App 双向同步。获取 Token：欧路词典官网 → 个人中心 → 开放 API。',
      cls: 'fleurdict-settings-desc',
    });

    new Setting(eudicSection)
      .setName('启用欧路同步')
      .setDesc('开启后可将生词同步到欧路词典 App，多端共享词库')
      .addToggle((toggle) => {
        toggle
          .setValue(this.plugin.settings.eudicEnabled)
          .onChange(async (value) => {
            this.plugin.settings.eudicEnabled = value;
            await this.plugin.saveSettings();
          });
      });

    new Setting(eudicSection)
      .setName('API Token')
      .setDesc(this.secretDesc('欧路词典 OpenAPI Token（在 my.eudic.net 获取）。'))
      .addText((text) => {
        text
          .setPlaceholder('输入你的 API Token')
          .setValue(this.plugin.settings.eudicToken)
          .onChange(async (value) => {
            this.plugin.settings.eudicToken = value;
            await this.plugin.saveSettings();
          });
        text.inputEl.type = 'password';
        text.inputEl.autocomplete = 'off';
      });

    new Setting(eudicSection)
      .setName('语言')
      .setDesc('生词本对应的语言')
      .addDropdown((dropdown) => {
        dropdown
          .addOption('en', '英语')
          .addOption('fr', '法语')
          .addOption('de', '德语')
          .addOption('es', '西班牙语')
          .setValue(this.plugin.settings.eudicLanguage)
          .onChange(async (value) => {
            this.plugin.settings.eudicLanguage = value as any;
            await this.plugin.saveSettings();
            // Reload categories after language change
            this.display();
          });
      });

    new Setting(eudicSection)
      .setName('同步模式')
      .setDesc('手动：点击按钮同步；自动：每次加入生词本时自动同步到欧路')
      .addDropdown((dropdown) => {
        dropdown
          .addOption('manual', '手动同步')
          .addOption('auto', '自动同步')
          .setValue(this.plugin.settings.eudicSyncMode)
          .onChange(async (value) => {
            this.plugin.settings.eudicSyncMode = value as any;
            await this.plugin.saveSettings();
          });
      });

    // Test connection button
    new Setting(eudicSection)
      .setName('测试连接')
      .setDesc('验证 API Token 是否有效')
      .addButton((button) => {
        button
          .setButtonText('测试')
          .onClick(async () => {
            button.setDisabled(true);
            button.setButtonText('测试中...');
            const ok = await this.plugin.eudicService.testConnection();
            if (ok) {
              button.setButtonText('连接成功 ✓');
              button.setCta();
              new Notice('✓ 欧路词典连接成功');
            } else {
              button.setButtonText('连接失败 ✗');
              button.setWarning();
            }
            setTimeout(() => {
              button.setDisabled(false);
              button.setButtonText('测试');
              button.removeCta();
              button.buttonEl.removeClass('mod-warning');
            }, 3000);
          });
      });

    // Sync buttons
    new Setting(eudicSection)
      .setName('同步操作')
      .setDesc('手动触发同步')
      .addButton((button) => {
        button
          .setButtonText('本地 → 欧路')
          .onClick(async () => {
            button.setDisabled(true);
            button.setButtonText('同步中...');
            try {
              const localWords = this.plugin.wordbookManager.getAllEntries().map(e => e.word);
              const result = await this.plugin.eudicService.syncLocalToEudic(localWords);
              if (result.added === 0) {
                new Notice(`✓ 已是最新，本地 ${localWords.length} 个单词已同步到欧路`);
              } else {
                new Notice(`✓ 已同步 ${result.added} 个单词到欧路词典`);
              }
            } catch (error) {
              new Notice(`同步失败：${error}`);
            }
            button.setDisabled(false);
            button.setButtonText('本地 → 欧路');
          });
      })
      .addButton((button) => {
        button
          .setButtonText('欧路 → 本地')
          .onClick(async () => {
            button.setDisabled(true);
            button.setButtonText('同步中...');
            try {
              const words = await this.plugin.eudicService.syncEudicToLocal();
              let added = 0;
              for (const w of words) {
                const existing = this.plugin.wordbookManager.findEntry(w.word);
                if (!existing) {
                  await this.plugin.wordbookManager.addEntry(
                    w.word,
                    w.exp || '',
                    w.phon || '',
                    w.context_line
                  );
                  added++;
                }
              }
              new Notice(`✓ 从欧路同步了 ${added} 个新单词到本地`);
              this.plugin.refreshWordbookViews();
            } catch (error) {
              new Notice(`同步失败：${error}`);
            }
            button.setDisabled(false);
            button.setButtonText('欧路 → 本地');
          });
      });

    // =========================================================================
    // Section 3: AI Settings
    // =========================================================================
    const aiSection = containerEl.createDiv('fleurdict-settings-section');
    new Setting(aiSection).setHeading().setName('AI 设置');

    new Setting(aiSection)
      .setName('AI Provider')
      .setDesc('选择 AI 服务提供商')
      .addDropdown((dropdown) => {
        dropdown
          .addOption('deepseek', 'DeepSeek')
          .addOption('qwen', '通义千问')
          .addOption('glm', '智谱 GLM')
          .addOption('siliconflow', 'SiliconFlow')
          .addOption('custom', '自定义')
          .setValue(this.plugin.settings.aiProvider)
          .onChange(async (value) => {
            this.plugin.settings.aiProvider = value as any;
            await this.applyProviderPreset(value);
            await this.plugin.saveSettings();
          });
      });

    new Setting(aiSection)
      .setName('API Base URL')
      .setDesc('AI API 的基础 URL')
      .addText((text) => {
        this.aiBaseUrlText = text;
        text
          .setPlaceholder('https://api.deepseek.com/v1')
          .setValue(this.plugin.settings.aiBaseUrl)
          .onChange(async (value) => {
            this.plugin.settings.aiBaseUrl = value;
            await this.plugin.saveSettings();
          });
        text.inputEl.addEventListener('blur', () => {
          const value = this.plugin.settings.aiBaseUrl.trim();
          if (!value) return;
          const isLocalHttp = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(\/|$)/i.test(value);
          if (isLocalHttp || /^https:\/\//i.test(value)) return;
          if (/^http:\/\//i.test(value)) {
            new Notice('FleurDict：AI Base URL 使用 HTTP，API Key 与选中的文本会明文传输，建议改用 HTTPS。', 8000);
          } else {
            new Notice('FleurDict：AI Base URL 需要以 https:// 开头。', 8000);
          }
        });
      });

    new Setting(aiSection)
      .setName('API Key')
      .setDesc(this.secretDesc('AI API 密钥。'))
      .addText((text) => {
        text
          .setPlaceholder('sk-...')
          .setValue(this.plugin.settings.aiApiKey)
          .onChange(async (value) => {
            this.plugin.settings.aiApiKey = value;
            await this.plugin.saveSettings();
          });
        text.inputEl.type = 'password';
        text.inputEl.autocomplete = 'off';
      });

    new Setting(aiSection)
      .setName('模型')
      .setDesc('使用的 AI 模型名称')
      .addText((text) => {
        this.aiModelText = text;
        text
          .setPlaceholder('deepseek-flash')
          .setValue(this.plugin.settings.aiModel)
          .onChange(async (value) => {
            this.plugin.settings.aiModel = value;
            await this.plugin.saveSettings();
          });
      });

    new Setting(aiSection)
      .setName('Temperature')
      .setDesc('AI 回复的创造性程度（0 = 确定性，1 = 创造性）')
      .addSlider((slider) => {
        slider
          .setLimits(0, 1, 0.1)
          .setValue(this.plugin.settings.aiTemperature)
          .setDynamicTooltip()
          .onChange(async (value) => {
            this.plugin.settings.aiTemperature = value;
            await this.plugin.saveSettings();
          });
      });

    new Setting(aiSection)
      .setName('Max Tokens')
      .setDesc('AI 回复的最大 token 数')
      .addText((text) => {
        text
          .setPlaceholder('2048')
          .setValue(String(this.plugin.settings.aiMaxTokens))
          .onChange(async (value) => {
            const num = parseInt(value);
            if (!isNaN(num) && num > 0) {
              this.plugin.settings.aiMaxTokens = num;
              await this.plugin.saveSettings();
            }
          });
      });

    new Setting(aiSection)
      .setName('流式输出')
      .setDesc('启用 SSE 实时显示回复。若测试连接成功但详解提示 Failed to fetch，请关闭此项，改用 Obsidian 内置请求。')
      .addToggle((toggle) => {
        toggle
          .setValue(this.plugin.settings.aiStreaming)
          .onChange(async (value) => {
            this.plugin.settings.aiStreaming = value;
            await this.plugin.saveSettings();
          });
      });

    new Setting(aiSection)
      .setName('AI 详解自定义 Prompt')
      .setDesc('自定义 AI 详解的系统提示词，留空使用默认（资深英语教师七段式讲解）。占位符可用 {word} 代表查询单词。')
      .addTextArea((text) => {
        this.aiDetailPromptTextArea = text;
        text
          .setPlaceholder('留空使用默认提示词')
          .setValue(this.plugin.settings.aiDetailPrompt)
          .onChange(async (value) => {
            this.plugin.settings.aiDetailPrompt = value;
            await this.plugin.saveSettings();
          });
        text.inputEl.addClass('fleurdict-prompt-textarea');
      })
      .addExtraButton((btn) => {
        btn
          .setIcon('rotate-ccw')
          .setTooltip('恢复默认提示词')
          .onClick(async () => {
            this.plugin.settings.aiDetailPrompt = '';
            await this.plugin.saveSettings();
            this.aiDetailPromptTextArea?.setValue('');
          });
      });

    // Test AI connection button
    new Setting(aiSection)
      .setName('测试连接')
      .setDesc('验证 AI API 配置是否有效')
      .addButton((button) => {
        button
          .setButtonText('测试')
          .onClick(async () => {
            button.setDisabled(true);
            button.setButtonText('测试中...');
            const result = await this.plugin.llmService.testConnection();
            if (result.success) {
              button.setButtonText('连接成功 ✓');
              button.setCta();
              new Notice(`✓ ${result.message}`);
            } else {
              button.setButtonText('连接失败 ✗');
              button.setWarning();
              new Notice(`✗ ${result.message}`, 5000);
            }
            setTimeout(() => {
              button.setDisabled(false);
              button.setButtonText('测试');
              button.removeCta();
              button.buttonEl.removeClass('mod-warning');
            }, 3000);
          });
      });

    // =========================================================================
    // Section 4: Wordbook Settings
    // =========================================================================
    const wbSection = containerEl.createDiv('fleurdict-settings-section');
    new Setting(wbSection).setHeading().setName('生词本设置');

    new Setting(wbSection)
      .setName('自动提示加入生词本')
      .setDesc('查词后自动提示是否加入生词本')
      .addToggle((toggle) => {
        toggle
          .setValue(this.plugin.settings.autoAddToWordbook)
          .onChange(async (value) => {
            this.plugin.settings.autoAddToWordbook = value;
            await this.plugin.saveSettings();
          });
      });

    new Setting(wbSection)
      .setName('自动收录阈值')
      .setDesc('查询超过指定次数的单词自动收录到生词本')
      .addSlider((slider) => {
        slider
          .setLimits(0, 10, 1)
          .setValue(this.plugin.settings.autoAddThreshold)
          .setDynamicTooltip()
          .onChange(async (value) => {
            this.plugin.settings.autoAddThreshold = value;
            await this.plugin.saveSettings();
          });
      });

    // Statistics display
    const stats = this.plugin.wordbookManager.getStats();
    new Setting(wbSection)
      .setName('生词本统计')
      .setDesc(`单词：${stats.totalWords} 个 | 短语：${stats.totalPhrases} 个 | 今日待复习：${stats.dueToday} 个`)
      .addButton((button) => {
        button
          .setButtonText('导出生词本')
          .onClick(() => {
            this.plugin.app.workspace.trigger('fleurdict:export-wordbook');
          });
      });

    // =========================================================================
    // Section 5: Flashcard Settings
    // =========================================================================
    const fcSection = containerEl.createDiv('fleurdict-settings-section');
    new Setting(fcSection).setHeading().setName('闪卡设置');

    new Setting(fcSection)
      .setName('每日新卡上限')
      .setDesc('每天最多学习的新单词数量')
      .addText((text) => {
        text
          .setPlaceholder('20')
          .setValue(String(this.plugin.settings.dailyNewCardsLimit))
          .onChange(async (value) => {
            const num = parseInt(value);
            if (!isNaN(num) && num > 0) {
              this.plugin.settings.dailyNewCardsLimit = num;
              await this.plugin.saveSettings();
            }
          });
      });

    new Setting(fcSection)
      .setName('每日复习上限')
      .setDesc('每天最多复习的单词数量')
      .addText((text) => {
        text
          .setPlaceholder('200')
          .setValue(String(this.plugin.settings.dailyReviewLimit))
          .onChange(async (value) => {
            const num = parseInt(value);
            if (!isNaN(num) && num > 0) {
              this.plugin.settings.dailyReviewLimit = num;
              await this.plugin.saveSettings();
            }
          });
      });

    new Setting(fcSection)
      .setName('自动播放发音')
      .setDesc('展示闪卡时自动播放单词发音')
      .addToggle((toggle) => {
        toggle
          .setValue(this.plugin.settings.autoPlayAudio)
          .onChange(async (value) => {
            this.plugin.settings.autoPlayAudio = value;
            await this.plugin.saveSettings();
          });
      });

    new Setting(fcSection)
      .setName('开始今日复习')
      .setDesc(`今日待复习：${stats.dueToday} 个单词`)
      .addButton((button) => {
        button
          .setButtonText('开始复习')
          .setCta()
          .onClick(() => {
            this.plugin.app.workspace.trigger('fleurdict:start-flashcard');
          });
      });

    // =========================================================================
    // Section 6: Appearance & Shortcuts
    // =========================================================================
    const uiSection = containerEl.createDiv('fleurdict-settings-section');
    new Setting(uiSection).setHeading().setName('外观与快捷键');

    new Setting(uiSection)
      .setName('划词自动查询')
      .setDesc('在 Markdown 正文中用鼠标拖选 1–3 个英文单词后，自动将选中的词发给在线词典。默认关闭，双击查词始终可用。')
      .addToggle(toggle => toggle.setValue(this.plugin.settings.autoLookup).onChange(async value => {
        this.plugin.settings.autoLookup = value;
        await this.plugin.saveSettings();
      }));

    new Setting(uiSection)
      .setName('弹窗位置')
      .setDesc('选择跟随选区、固定位置，或使用上次拖动后的位置。')
      .addDropdown((dropdown) => {
        dropdown
          .addOption('selection', '跟随选区')
          .addOption('right', '固定右侧')
          .addOption('top', '固定顶部')
          .addOption('saved', '记住拖动位置')
          .setValue(this.plugin.settings.popupPosition)
          .onChange(async (value) => {
            this.plugin.settings.popupPosition = value as typeof this.plugin.settings.popupPosition;
            await this.plugin.saveSettings();
          });
      });

    new Setting(uiSection)
      .setName('弹窗宽度')
      .setDesc('词典弹窗的宽度（像素）')
      .addSlider((slider) => {
        slider
          .setLimits(300, 600, 20)
          .setValue(this.plugin.settings.popupWidth)
          .setDynamicTooltip()
          .onChange(async (value) => {
            this.plugin.settings.popupWidth = value;
            await this.plugin.saveSettings();
          });
      });

    new Setting(uiSection)
      .setName('显示音标')
      .addToggle((toggle) => {
        toggle
          .setValue(this.plugin.settings.showPhonetic)
          .onChange(async (value) => {
            this.plugin.settings.showPhonetic = value;
            await this.plugin.saveSettings();
          });
      });

    new Setting(uiSection)
      .setName('显示例句')
      .addToggle((toggle) => {
        toggle
          .setValue(this.plugin.settings.showExamples)
          .onChange(async (value) => {
            this.plugin.settings.showExamples = value;
            await this.plugin.saveSettings();
          });
      });

    new Setting(uiSection)
      .setName('显示发音按钮')
      .addToggle((toggle) => {
        toggle
          .setValue(this.plugin.settings.showAudioButton)
          .onChange(async (value) => {
            this.plugin.settings.showAudioButton = value;
            await this.plugin.saveSettings();
          });
      });

    new Setting(uiSection)
      .setName('显示 AI 详解按钮')
      .addToggle((toggle) => {
        toggle
          .setValue(this.plugin.settings.showAIDetailButton)
          .onChange(async (value) => {
            this.plugin.settings.showAIDetailButton = value;
            await this.plugin.saveSettings();
          });
      });

    new Setting(uiSection)
      .setName('显示加入生词本按钮')
      .addToggle((toggle) => {
        toggle
          .setValue(this.plugin.settings.showAddToWordbookButton)
          .onChange(async (value) => {
            this.plugin.settings.showAddToWordbookButton = value;
            await this.plugin.saveSettings();
          });
      });

    // Reading mode context menu
    new Setting(uiSection)
      .setName('阅读模式右键菜单')
      .setDesc('启用后，在阅读模式下右键点击单词会显示 FleurDict 专属菜单（查词、加入生词本等）')
      .addToggle((toggle) => {
        toggle
          .setValue(this.plugin.settings.readingModeContextMenu)
          .onChange(async (value) => {
            this.plugin.settings.readingModeContextMenu = value;
            await this.plugin.saveSettings();
          });
      });

    new Setting(uiSection)
      .setName('PDF 双击查词')
      .setDesc('启用后，在 PDF 文档中双击单词即可查词，弹窗中可加入生词本或 AI 详解。只控制双击，不影响右键菜单。')
      .addToggle((toggle) => {
        toggle
          .setValue(this.plugin.settings.pdfLookupEnabled)
          .onChange(async (value) => {
            this.plugin.settings.pdfLookupEnabled = value;
            await this.plugin.saveSettings();
          });
      });

    new Setting(uiSection)
      .setName('PDF 右键菜单')
      .setDesc('启用后，在 PDF 中选中英文再右键，会用 FleurDict 菜单替代 PDF 原生菜单（查词、加入生词本、AI 翻译、AI 详解）。关闭后完全交还原生菜单，不与其它插件争抢。')
      .addToggle((toggle) => {
        toggle
          .setValue(this.plugin.settings.pdfContextMenu)
          .onChange(async (value) => {
            this.plugin.settings.pdfContextMenu = value;
            await this.plugin.saveSettings();
          });
      });

    new Setting(uiSection)
      .setName('PDF 生词高亮')
      .setDesc('在 PDF 文档中持久高亮生词本内的单词（红=陌生、黄=渐熟、绿=熟悉，与笔记一致）')
      .addToggle((toggle) => {
        toggle
          .setValue(this.plugin.settings.pdfHighlightEnabled)
          .onChange(async (value) => {
            this.plugin.settings.pdfHighlightEnabled = value;
            await this.plugin.saveSettings();
            this.plugin.pdfWordHighlighter?.updateSettings(this.plugin.settings);
          });
      });

    // =========================================================================
    // 生词高亮控制（笔记：编辑模式 + 阅读模式）
    // =========================================================================
    const highlightSection = containerEl.createDiv('fleurdict-settings-section');
    new Setting(highlightSection).setHeading().setName('生词高亮控制');

    highlightSection.createEl('p', {
      text: '全局开关：关闭后所有笔记（编辑模式与阅读模式）都不再高亮生词，不影响生词本数据。',
      cls: 'fleurdict-settings-desc',
    });

    new Setting(highlightSection)
      .setName('启用生词高亮')
      .setDesc('关闭后所有笔记（编辑与阅读模式）都不再高亮生词（不影响生词本数据）')
      .addToggle((toggle) => {
        toggle
          .setValue(this.plugin.settings.highlightEnabled)
          .onChange(async (value) => {
            this.plugin.settings.highlightEnabled = value;
            await this.plugin.saveSettings();
            // 刷新所有已打开的编辑器与阅读视图，开关立即生效
            const { refreshAllEditorHighlights } = await import('./features/word-highlighter');
            refreshAllEditorHighlights(this.plugin);
            this.plugin.readingModeHandler?.refreshAllReadingViews();
            new Notice(value ? '已启用生词高亮' : '已关闭生词高亮');
          });
      });

    // =========================================================================
    // 密钥存储（AI API Key / 欧路 Token 的保存位置）
    // =========================================================================
    const secretSection = containerEl.createDiv('fleurdict-settings-section');
    new Setting(secretSection).setHeading().setName('密钥存储');

    secretSection.createEl('p', {
      text: '决定 AI API Key 与欧路 Token 保存在哪里。切换后密钥会自动搬到新位置，不会丢失，也不需要重新填写。',
      cls: 'fleurdict-settings-desc',
    });

    new Setting(secretSection)
      .setName('密钥保存位置')
      .setDesc(
        this.plugin.secretStorageAvailable
          ? '系统钥匙串更安全，但密钥不进 vault，因此每台设备都要各自填写一次；data.json 可随 vault 同步给多台设备共用，代价是密钥以明文保存在仓库中。'
          : '当前 Obsidian 版本不支持系统钥匙串，密钥只能明文保存在 data.json。',
      )
      .addDropdown((dropdown) => {
        dropdown.addOption('system', '系统钥匙串（推荐）');
        dropdown.addOption('vault', 'data.json（随 vault 同步）');
        dropdown.setValue(this.plugin.secretBackend);
        if (!this.plugin.secretStorageAvailable) {
          dropdown.setDisabled(true);
        }
        dropdown.onChange(async (value) => {
          const mode = value === 'vault' ? 'vault' : 'system';
          const result = await this.plugin.setSecretStorageMode(mode);
          if (!result.ok) {
            new Notice(
              `FleurDict：密钥移入系统钥匙串失败（${result.failed.join('、')}），已保持原设置`,
            );
          } else if (mode === 'vault') {
            new Notice('FleurDict：密钥将以明文保存在 data.json，并随 vault 同步');
          } else {
            new Notice('FleurDict：密钥已移入系统钥匙串，data.json 中不再保存明文');
          }
          // 重新渲染，让上方两处密钥说明与下方警告同步更新
          this.display();
        });
      });

    if (this.plugin.secretStorageAvailable && this.plugin.secretBackend === 'vault') {
      secretSection.createEl('p', {
        text: '注意：当前为明文存储。密钥会随 Obsidian Sync / iCloud / OneDrive 上传到云端，请确认你接受这一点。',
        cls: 'fleurdict-settings-desc mod-warning',
      });
    }
  }

  /**
   * Describes where a secret is currently kept. Shared by the two key fields
   * so their wording always matches the「密钥保存位置」setting.
   */
  private secretDesc(base: string): string {
    if (!this.plugin.secretStorageAvailable) {
      return `${base}当前 Obsidian 版本不支持系统钥匙串，将以明文保存在 data.json。`;
    }
    return this.plugin.secretBackend === 'system'
      ? `${base}已保存在系统钥匙串，不会写入 data.json，也不会随 vault 同步。`
      : `${base}当前以明文保存在 data.json，会随 vault 同步到其他设备。`;
  }

  /**
   * Apply provider preset
   */
  private async applyProviderPreset(provider: string): Promise<void> {
    const presets: Record<string, { baseUrl: string; model: string }> = {
      deepseek: {
        baseUrl: 'https://api.deepseek.com/v1',
        model: 'deepseek-flash',
      },
      qwen: {
        baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
        model: 'qwen-turbo',
      },
      glm: {
        baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
        model: 'glm-4-flash',
      },
      siliconflow: {
        baseUrl: 'https://api.siliconflow.cn/v1',
        model: 'deepseek-ai/DeepSeek-V3',
      },
    };

    const preset = presets[provider];
    if (preset) {
      this.plugin.settings.aiBaseUrl = preset.baseUrl;
      this.plugin.settings.aiModel = preset.model;
      // Sync DOM controls so UI reflects the new values immediately
      this.aiBaseUrlText?.setValue(preset.baseUrl);
      this.aiModelText?.setValue(preset.model);
    }
  }
}
