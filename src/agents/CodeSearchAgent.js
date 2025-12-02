/**
 * CodeSearchAgent - 代码搜索 Agent
 * 负责在代码文件中执行搜索操作，支持多种搜索策略
 */
const BaseAgent = require('./BaseAgent');
const {
  queryToRegex,
  searchInContent,
  extractSnippet,
  calculateRelevanceScore,
  highlightMatches,
  SearchStrategy
} = require('../utils/searchUtils');
const { readFileContent, getRelativePath, getLanguageByExtension } = require('../utils/fileUtils');
const path = require('path');

class CodeSearchAgent extends BaseAgent {
  constructor(options = {}) {
    super('CodeSearchAgent', options);

    this.config = {
      strategy: options.strategy || SearchStrategy.EXACT,
      maxResults: options.maxResults || 20,
      maxMatchesPerFile: options.maxMatchesPerFile || 5,
      contextLines: options.contextLines || 3,
      caseSensitive: options.caseSensitive || false,
      wholeWord: options.wholeWord || false,
      sortByRelevance: options.sortByRelevance !== false,
      ...options
    };
  }

  /**
   * 执行代码搜索
   * @param {Object} input - 搜索输入
   * @param {string} input.query - 搜索查询
   * @param {string[]} input.files - 要搜索的文件列表
   * @param {string} input.baseDir - 基础目录（用于显示相对路径）
   * @returns {Promise<Object>} - 搜索结果
   */
  async _execute(input) {
    const { query, files, baseDir } = input;

    if (!query) {
      throw new Error('Search query is required');
    }

    if (!files || files.length === 0) {
      throw new Error('No files to search');
    }

    this.log('info', `Searching for "${query}" in ${files.length} files`);
    this.log('info', `Strategy: ${this.config.strategy}, Max results: ${this.config.maxResults}`);

    let results;

    switch (this.config.strategy) {
      case SearchStrategy.REGEX:
        results = await this._regexSearch(query, files, baseDir, true);
        break;
      case SearchStrategy.FUZZY:
        results = await this._fuzzySearch(query, files, baseDir);
        break;
      case SearchStrategy.SEMANTIC:
        results = await this._semanticSearch(query, files, baseDir);
        break;
      case SearchStrategy.EXACT:
      default:
        results = await this._regexSearch(query, files, baseDir, false);
        break;
    }

    // 按相关性排序
    if (this.config.sortByRelevance) {
      results.sort((a, b) => b.relevanceScore - a.relevanceScore);
    }

    // 限制结果数量
    const limitedResults = results.slice(0, this.config.maxResults);

    this.log('info', `Found ${results.length} matches, returning ${limitedResults.length}`);

    return {
      query,
      strategy: this.config.strategy,
      totalMatches: results.length,
      returnedMatches: limitedResults.length,
      results: limitedResults,
      searchConfig: {
        caseSensitive: this.config.caseSensitive,
        wholeWord: this.config.wholeWord,
        contextLines: this.config.contextLines
      }
    };
  }

  /**
   * 正则搜索
   * @param {string} query - 搜索查询
   * @param {string[]} files - 文件列表
   * @param {string} baseDir - 基础目录
   * @param {boolean} useRawRegex - 是否使用原始正则
   * @returns {Promise<Array>} - 搜索结果
   */
  async _regexSearch(query, files, baseDir, useRawRegex) {
    const regex = queryToRegex(query, {
      caseSensitive: this.config.caseSensitive,
      wholeWord: this.config.wholeWord,
      useRegex: useRawRegex
    });

    const results = [];
    let filesSearched = 0;

    for (const file of files) {
      if (results.length >= this.config.maxResults * 2) {
        // 提前退出，但多搜索一些以便排序
        break;
      }

      const content = await readFileContent(file);
      if (!content) continue;

      filesSearched++;

      const matches = searchInContent(content, regex, {
        maxMatchesPerFile: this.config.maxMatchesPerFile
      });

      for (const match of matches) {
        const snippet = extractSnippet(content, match.line, this.config.contextLines);
        const relativePath = baseDir ? getRelativePath(file, baseDir) : file;
        const relevanceScore = calculateRelevanceScore(snippet.text, query);

        results.push({
          file: relativePath,
          absolutePath: file,
          language: getLanguageByExtension(path.extname(file)),
          line: match.line,
          column: match.column,
          matchText: match.match,
          lineContent: match.lineContent,
          snippet: snippet.text,
          snippetLines: snippet.lines,
          relevanceScore
        });
      }
    }

    this.log('info', `Searched ${filesSearched} files`);
    return results;
  }

  /**
   * 模糊搜索 - 使用基于 token 的匹配
   * @param {string} query - 搜索查询
   * @param {string[]} files - 文件列表
   * @param {string} baseDir - 基础目录
   * @returns {Promise<Array>} - 搜索结果
   */
  async _fuzzySearch(query, files, baseDir) {
    const tokens = query.toLowerCase().split(/\s+/).filter(t => t.length > 0);
    const results = [];

    for (const file of files) {
      if (results.length >= this.config.maxResults * 2) break;

      const content = await readFileContent(file);
      if (!content) continue;

      const lines = content.split(/\r?\n/);
      const contentLower = content.toLowerCase();

      // 检查文件是否包含所有 token
      const fileContainsAllTokens = tokens.every(t => contentLower.includes(t));
      if (!fileContainsAllTokens) continue;

      // 找到包含最多 token 的行
      for (let i = 0; i < lines.length; i++) {
        const lineLower = lines[i].toLowerCase();
        const matchedTokens = tokens.filter(t => lineLower.includes(t));

        if (matchedTokens.length > 0) {
          const snippet = extractSnippet(content, i + 1, this.config.contextLines);
          const relativePath = baseDir ? getRelativePath(file, baseDir) : file;
          const relevanceScore = matchedTokens.length / tokens.length;

          results.push({
            file: relativePath,
            absolutePath: file,
            language: getLanguageByExtension(path.extname(file)),
            line: i + 1,
            column: 1,
            matchText: matchedTokens.join(', '),
            lineContent: lines[i],
            snippet: snippet.text,
            snippetLines: snippet.lines,
            relevanceScore,
            matchedTokens
          });

          // 限制每个文件的匹配数
          if (results.filter(r => r.absolutePath === file).length >= this.config.maxMatchesPerFile) {
            break;
          }
        }
      }
    }

    return results;
  }

  /**
   * 语义搜索 - 基于代码结构的搜索
   * 识别函数、类、变量等定义
   * @param {string} query - 搜索查询
   * @param {string[]} files - 文件列表
   * @param {string} baseDir - 基础目录
   * @returns {Promise<Array>} - 搜索结果
   */
  async _semanticSearch(query, files, baseDir) {
    const results = [];
    const queryLower = query.toLowerCase();

    // 定义代码结构模式
    const patterns = {
      function: [
        /function\s+(\w+)\s*\(/g,                    // function name()
        /(\w+)\s*=\s*function\s*\(/g,                // name = function()
        /(\w+)\s*=\s*\([^)]*\)\s*=>/g,              // name = () =>
        /(\w+)\s*:\s*function\s*\(/g,               // name: function()
        /(\w+)\s*:\s*\([^)]*\)\s*=>/g,              // name: () =>
        /async\s+function\s+(\w+)\s*\(/g,           // async function name()
        /def\s+(\w+)\s*\(/g,                         // Python def
        /func\s+(\w+)\s*\(/g,                        // Go func
      ],
      class: [
        /class\s+(\w+)/g,                            // class Name
        /interface\s+(\w+)/g,                        // interface Name
        /type\s+(\w+)\s*=/g,                         // type Name =
        /struct\s+(\w+)/g,                           // Go struct
      ],
      variable: [
        /(?:const|let|var)\s+(\w+)\s*=/g,           // JS variables
        /(\w+)\s*:\s*\w+\s*=/g,                      // TypeScript typed
      ],
      import: [
        /import\s+.*from\s+['"]([^'"]+)['"]/g,      // ES6 import
        /require\s*\(\s*['"]([^'"]+)['"]\s*\)/g,    // CommonJS require
        /from\s+(\w+)\s+import/g,                    // Python import
      ]
    };

    for (const file of files) {
      if (results.length >= this.config.maxResults * 2) break;

      const content = await readFileContent(file);
      if (!content) continue;

      const lines = content.split(/\r?\n/);

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];

        for (const [type, regexList] of Object.entries(patterns)) {
          for (const regex of regexList) {
            regex.lastIndex = 0;
            let match;

            while ((match = regex.exec(line)) !== null) {
              const identifier = match[1];
              if (identifier && identifier.toLowerCase().includes(queryLower)) {
                const snippet = extractSnippet(content, i + 1, this.config.contextLines);
                const relativePath = baseDir ? getRelativePath(file, baseDir) : file;

                // 计算相关性 - 完全匹配得分更高
                let relevanceScore = 0.5;
                if (identifier.toLowerCase() === queryLower) {
                  relevanceScore = 1.0;
                } else if (identifier.toLowerCase().startsWith(queryLower)) {
                  relevanceScore = 0.8;
                }

                results.push({
                  file: relativePath,
                  absolutePath: file,
                  language: getLanguageByExtension(path.extname(file)),
                  line: i + 1,
                  column: match.index + 1,
                  matchText: identifier,
                  matchType: type,
                  lineContent: line,
                  snippet: snippet.text,
                  snippetLines: snippet.lines,
                  relevanceScore
                });
              }
            }
          }
        }
      }
    }

    return results;
  }

  /**
   * 格式化搜索结果用于显示
   * @param {Array} results - 搜索结果
   * @param {Object} options - 格式化选项
   * @returns {string} - 格式化的字符串
   */
  formatResults(results, options = {}) {
    const {
      showSnippet = true,
      highlight = true,
      maxSnippetLines = 7
    } = options;

    if (results.length === 0) {
      return 'No matches found.';
    }

    let output = `Found ${results.length} match(es):\n\n`;

    for (let i = 0; i < results.length; i++) {
      const result = results[i];
      output += `[${i + 1}] ${result.file}:${result.line}`;

      if (result.matchType) {
        output += ` (${result.matchType})`;
      }

      output += `\n`;

      if (showSnippet) {
        const snippetLines = result.snippet.split('\n').slice(0, maxSnippetLines);
        output += '```' + result.language + '\n';
        output += snippetLines.join('\n');
        output += '\n```\n\n';
      }
    }

    return output;
  }
}

module.exports = CodeSearchAgent;
