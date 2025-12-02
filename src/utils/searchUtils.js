/**
 * 搜索工具函数
 */

/**
 * 转义正则表达式特殊字符
 * @param {string} string - 输入字符串
 * @returns {string} - 转义后的字符串
 */
function escapeRegExp(string) {
  return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * 将查询转换为正则表达式
 * @param {string} query - 搜索查询
 * @param {Object} options - 配置选项
 * @returns {RegExp} - 正则表达式
 */
function queryToRegex(query, options = {}) {
  const {
    caseSensitive = false,
    wholeWord = false,
    useRegex = false
  } = options;

  let pattern;

  if (useRegex) {
    // 直接使用用户提供的正则
    pattern = query;
  } else {
    // 将查询拆分为 token，用 OR 连接
    const tokens = query.split(/\s+/).filter(t => t.length > 0);
    const escapedTokens = tokens.map(t => escapeRegExp(t));

    if (wholeWord) {
      pattern = escapedTokens.map(t => `\\b${t}\\b`).join('|');
    } else {
      pattern = escapedTokens.join('|');
    }
  }

  const flags = caseSensitive ? 'g' : 'gi';
  return new RegExp(pattern, flags);
}

/**
 * 搜索匹配结果
 * @typedef {Object} SearchMatch
 * @property {string} file - 文件路径
 * @property {number} line - 行号
 * @property {number} column - 列号
 * @property {string} lineContent - 匹配行内容
 * @property {string} snippet - 代码片段（包含上下文）
 * @property {string} match - 匹配的文本
 */

/**
 * 在内容中搜索匹配
 * @param {string} content - 文件内容
 * @param {RegExp} regex - 搜索正则
 * @param {Object} options - 配置选项
 * @returns {Array<{line: number, column: number, lineContent: string, match: string}>}
 */
function searchInContent(content, regex, options = {}) {
  const { maxMatchesPerFile = 10 } = options;

  const matches = [];
  const lines = content.split(/\r?\n/);

  for (let i = 0; i < lines.length && matches.length < maxMatchesPerFile; i++) {
    const line = lines[i];
    // 重置 regex lastIndex
    regex.lastIndex = 0;

    let match;
    while ((match = regex.exec(line)) !== null && matches.length < maxMatchesPerFile) {
      matches.push({
        line: i + 1, // 1-indexed
        column: match.index + 1,
        lineContent: line,
        match: match[0]
      });

      // 避免无限循环（对于零宽匹配）
      if (match.index === regex.lastIndex) {
        regex.lastIndex++;
      }
    }
  }

  return matches;
}

/**
 * 提取代码片段（带上下文）
 * @param {string} content - 文件内容
 * @param {number} lineNumber - 目标行号（1-indexed）
 * @param {number} contextLines - 上下文行数
 * @returns {Object} - 代码片段信息
 */
function extractSnippet(content, lineNumber, contextLines = 3) {
  const lines = content.split(/\r?\n/);
  const startLine = Math.max(0, lineNumber - 1 - contextLines);
  const endLine = Math.min(lines.length, lineNumber + contextLines);

  const snippetLines = [];
  for (let i = startLine; i < endLine; i++) {
    snippetLines.push({
      lineNumber: i + 1,
      content: lines[i],
      isMatch: i + 1 === lineNumber
    });
  }

  return {
    startLine: startLine + 1,
    endLine,
    lines: snippetLines,
    text: snippetLines.map(l => l.content).join('\n')
  };
}

/**
 * 计算查询与内容的相关性得分
 * @param {string} content - 内容
 * @param {string} query - 查询
 * @returns {number} - 相关性得分 (0-1)
 */
function calculateRelevanceScore(content, query) {
  const tokens = query.toLowerCase().split(/\s+/).filter(t => t.length > 0);
  const contentLower = content.toLowerCase();

  let matchCount = 0;
  let totalWeight = 0;

  for (const token of tokens) {
    const count = (contentLower.match(new RegExp(escapeRegExp(token), 'gi')) || []).length;
    if (count > 0) {
      matchCount++;
      // 较长的 token 权重更高
      totalWeight += Math.min(count, 10) * Math.log(token.length + 1);
    }
  }

  // 计算得分：匹配的 token 比例 * 权重因子
  const tokenMatchRatio = tokens.length > 0 ? matchCount / tokens.length : 0;
  const normalizedWeight = totalWeight / (tokens.length * 10 || 1);

  return Math.min(1, tokenMatchRatio * 0.7 + normalizedWeight * 0.3);
}

/**
 * 搜索策略枚举
 */
const SearchStrategy = {
  EXACT: 'exact',           // 精确匹配
  FUZZY: 'fuzzy',           // 模糊匹配
  REGEX: 'regex',           // 正则匹配
  SEMANTIC: 'semantic'      // 语义搜索（需要 AI）
};

/**
 * 高亮匹配文本
 * @param {string} text - 原始文本
 * @param {RegExp} regex - 匹配正则
 * @param {string} startTag - 开始标签
 * @param {string} endTag - 结束标签
 * @returns {string} - 高亮后的文本
 */
function highlightMatches(text, regex, startTag = '\x1b[1;33m', endTag = '\x1b[0m') {
  regex.lastIndex = 0;
  return text.replace(regex, match => `${startTag}${match}${endTag}`);
}

module.exports = {
  escapeRegExp,
  queryToRegex,
  searchInContent,
  extractSnippet,
  calculateRelevanceScore,
  highlightMatches,
  SearchStrategy
};
