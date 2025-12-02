/**
 * AgentOrchestrator - Agent 编排器
 * 负责协调多个 Agent 协同工作，实现完整的代码搜索流程
 */
const BaseAgent = require('./BaseAgent');
const FileDiscoveryAgent = require('./FileDiscoveryAgent');
const CodeSearchAgent = require('./CodeSearchAgent');
const SummaryAgent = require('./SummaryAgent');
const { SearchStrategy } = require('../utils/searchUtils');

class AgentOrchestrator extends BaseAgent {
  constructor(options = {}) {
    super('AgentOrchestrator', options);

    this.config = {
      // 文件发现配置
      ignoreDirs: options.ignoreDirs,
      extensions: options.extensions,
      maxFileSize: options.maxFileSize,

      // 搜索配置
      searchStrategy: options.searchStrategy || SearchStrategy.EXACT,
      maxResults: options.maxResults || 10,
      contextLines: options.contextLines || 3,
      caseSensitive: options.caseSensitive || false,
      wholeWord: options.wholeWord || false,

      // 摘要配置
      enableSummary: options.enableSummary !== false,
      summaryType: options.summaryType || 'general',
      apiKey: options.apiKey || process.env.OPENAI_API_KEY,
      model: options.model || 'gpt-3.5-turbo',

      // 其他配置
      verbose: options.verbose || false,
      ...options
    };

    // 初始化子 Agent
    this.fileDiscoveryAgent = new FileDiscoveryAgent({
      ignoreDirs: this.config.ignoreDirs,
      extensions: this.config.extensions,
      maxFileSize: this.config.maxFileSize,
      verbose: this.config.verbose
    });

    this.codeSearchAgent = new CodeSearchAgent({
      strategy: this.config.searchStrategy,
      maxResults: this.config.maxResults,
      contextLines: this.config.contextLines,
      caseSensitive: this.config.caseSensitive,
      wholeWord: this.config.wholeWord,
      verbose: this.config.verbose
    });

    this.summaryAgent = new SummaryAgent({
      apiKey: this.config.apiKey,
      model: this.config.model,
      verbose: this.config.verbose
    });

    // 执行历史
    this.history = [];
  }

  /**
   * 执行完整的搜索流程
   * @param {Object} input - 输入参数
   * @param {string} input.query - 搜索查询
   * @param {string} input.directory - 目标目录
   * @param {Object} [input.options] - 额外选项
   * @returns {Promise<Object>} - 完整的搜索结果
   */
  async _execute(input) {
    const { query, directory, options = {} } = input;

    if (!query) {
      throw new Error('Search query is required');
    }

    if (!directory) {
      throw new Error('Directory is required');
    }

    const startTime = Date.now();
    const execution = {
      id: Date.now().toString(36),
      query,
      directory,
      startTime: new Date().toISOString(),
      steps: []
    };

    try {
      // Step 1: 文件发现
      this.log('info', 'Step 1: Discovering files...');
      const discoveryResult = await this.fileDiscoveryAgent.execute({
        directory,
        includePatterns: options.includePatterns || [],
        excludePatterns: options.excludePatterns || []
      });

      execution.steps.push({
        name: 'fileDiscovery',
        success: discoveryResult.success,
        result: discoveryResult.success ? {
          totalFiles: discoveryResult.result.totalFiles,
          byLanguage: discoveryResult.result.byLanguage
        } : null,
        error: discoveryResult.error
      });

      if (!discoveryResult.success || discoveryResult.result.totalFiles === 0) {
        return {
          success: false,
          error: 'No files found to search',
          execution
        };
      }

      // Step 2: 代码搜索
      this.log('info', 'Step 2: Searching code...');
      const searchResult = await this.codeSearchAgent.execute({
        query,
        files: discoveryResult.result.files.map(f => f.path),
        baseDir: directory
      });

      execution.steps.push({
        name: 'codeSearch',
        success: searchResult.success,
        result: searchResult.success ? {
          totalMatches: searchResult.result.totalMatches,
          returnedMatches: searchResult.result.returnedMatches
        } : null,
        error: searchResult.error
      });

      if (!searchResult.success) {
        return {
          success: false,
          error: searchResult.error,
          execution
        };
      }

      // Step 3: 生成摘要（可选）
      let summaryResult = null;
      if (this.config.enableSummary && searchResult.result.results.length > 0) {
        this.log('info', 'Step 3: Generating summary...');
        summaryResult = await this.summaryAgent.execute({
          query,
          searchResults: searchResult.result.results,
          summaryType: options.summaryType || this.config.summaryType
        });

        execution.steps.push({
          name: 'summary',
          success: summaryResult.success,
          result: summaryResult.success ? {
            hasResults: summaryResult.result.hasResults,
            type: summaryResult.result.type
          } : null,
          error: summaryResult.error
        });
      }

      // 记录执行历史
      const duration = Date.now() - startTime;
      execution.duration = duration;
      execution.endTime = new Date().toISOString();
      this.history.push(execution);

      // 返回完整结果
      return {
        success: true,
        query,
        directory,
        duration,

        // 文件发现结果
        files: {
          total: discoveryResult.result.totalFiles,
          byLanguage: discoveryResult.result.byLanguage,
          byDirectory: discoveryResult.result.byDirectory
        },

        // 搜索结果
        search: {
          strategy: searchResult.result.strategy,
          totalMatches: searchResult.result.totalMatches,
          results: searchResult.result.results
        },

        // 摘要结果
        summary: summaryResult?.success ? summaryResult.result.summary : null,

        // 执行详情
        execution
      };

    } catch (err) {
      execution.error = err.message;
      execution.endTime = new Date().toISOString();
      this.history.push(execution);

      throw err;
    }
  }

  /**
   * 迭代搜索 - 基于上一次结果进行更精细的搜索
   * @param {string} refinedQuery - 精炼后的查询
   * @param {Object} previousResult - 上一次的搜索结果
   * @returns {Promise<Object>} - 新的搜索结果
   */
  async refineSearch(refinedQuery, previousResult) {
    if (!previousResult || !previousResult.search) {
      throw new Error('Previous search result is required for refinement');
    }

    this.log('info', `Refining search with query: "${refinedQuery}"`);

    // 只在之前匹配的文件中搜索
    const files = [...new Set(previousResult.search.results.map(r => r.absolutePath))];

    if (files.length === 0) {
      return {
        success: true,
        query: refinedQuery,
        search: {
          totalMatches: 0,
          results: []
        },
        summary: 'No files from previous search to refine.'
      };
    }

    const searchResult = await this.codeSearchAgent.execute({
      query: refinedQuery,
      files,
      baseDir: previousResult.directory
    });

    if (!searchResult.success) {
      throw new Error(searchResult.error);
    }

    // 生成新的摘要
    let summary = null;
    if (this.config.enableSummary && searchResult.result.results.length > 0) {
      const summaryResult = await this.summaryAgent.execute({
        query: refinedQuery,
        searchResults: searchResult.result.results,
        summaryType: this.config.summaryType
      });

      if (summaryResult.success) {
        summary = summaryResult.result.summary;
      }
    }

    return {
      success: true,
      query: refinedQuery,
      isRefinement: true,
      originalQuery: previousResult.query,
      search: {
        totalMatches: searchResult.result.totalMatches,
        results: searchResult.result.results
      },
      summary
    };
  }

  /**
   * 获取目录概览
   * @param {string} directory - 目录路径
   * @returns {Promise<Object>} - 目录概览
   */
  async getDirectoryOverview(directory) {
    const discoveryResult = await this.fileDiscoveryAgent.execute({ directory });

    if (!discoveryResult.success) {
      throw new Error(discoveryResult.error);
    }

    const tree = await this.fileDiscoveryAgent.getDirectoryTree(directory);

    return {
      directory,
      totalFiles: discoveryResult.result.totalFiles,
      byLanguage: discoveryResult.result.byLanguage,
      byDirectory: discoveryResult.result.byDirectory,
      tree
    };
  }

  /**
   * 切换搜索策略
   * @param {string} strategy - 新的搜索策略
   */
  setSearchStrategy(strategy) {
    if (!Object.values(SearchStrategy).includes(strategy)) {
      throw new Error(`Invalid strategy: ${strategy}. Valid strategies: ${Object.values(SearchStrategy).join(', ')}`);
    }

    this.config.searchStrategy = strategy;
    this.codeSearchAgent = new CodeSearchAgent({
      ...this.codeSearchAgent.config,
      strategy
    });

    this.log('info', `Search strategy changed to: ${strategy}`);
  }

  /**
   * 获取执行历史
   * @param {number} limit - 返回的历史记录数量
   * @returns {Array} - 执行历史
   */
  getHistory(limit = 10) {
    return this.history.slice(-limit);
  }

  /**
   * 清除执行历史
   */
  clearHistory() {
    this.history = [];
  }

  /**
   * 格式化输出结果
   * @param {Object} result - 搜索结果
   * @param {Object} options - 格式化选项
   * @returns {string} - 格式化的字符串
   */
  formatOutput(result, options = {}) {
    const {
      showFiles = false,
      showSnippets = true,
      showSummary = true
    } = options;

    let output = '';

    // 显示查询信息
    output += `Query: "${result.query}"\n`;
    output += `Directory: ${result.directory}\n`;
    output += `Duration: ${result.duration}ms\n\n`;

    // 显示文件统计
    if (showFiles) {
      output += `=== Files (${result.files.total}) ===\n`;
      for (const [lang, stats] of Object.entries(result.files.byLanguage)) {
        output += `  ${lang}: ${stats.count} (${stats.percentage})\n`;
      }
      output += '\n';
    }

    // 显示搜索结果
    output += `=== Search Results (${result.search.totalMatches} matches) ===\n\n`;

    if (showSnippets) {
      for (let i = 0; i < result.search.results.length; i++) {
        const r = result.search.results[i];
        output += `[${i + 1}] ${r.file}:${r.line}`;
        if (r.matchType) output += ` (${r.matchType})`;
        output += '\n';
        output += '```' + r.language + '\n';
        output += r.snippet + '\n';
        output += '```\n\n';
      }
    } else {
      for (const r of result.search.results) {
        output += `  - ${r.file}:${r.line}\n`;
      }
      output += '\n';
    }

    // 显示摘要
    if (showSummary && result.summary) {
      output += `=== Summary ===\n\n`;
      output += result.summary + '\n';
    }

    return output;
  }
}

module.exports = AgentOrchestrator;
