/**
 * SummaryAgent - 代码摘要 Agent
 * 负责调用 AI 对搜索结果进行摘要和解释
 */
const BaseAgent = require('./BaseAgent');

class SummaryAgent extends BaseAgent {
  constructor(options = {}) {
    super('SummaryAgent', options);

    this.config = {
      apiKey: options.apiKey || process.env.OPENAI_API_KEY,
      model: options.model || 'gpt-3.5-turbo',
      maxTokens: options.maxTokens || 800,
      temperature: options.temperature || 0.3,
      baseUrl: options.baseUrl || 'https://api.openai.com/v1',
      ...options
    };

    this.openai = null;
  }

  /**
   * 初始化 OpenAI 客户端
   */
  _initOpenAI() {
    if (this.openai) return;

    const OpenAI = require('openai');
    this.openai = new OpenAI({
      apiKey: this.config.apiKey,
      baseURL: this.config.baseUrl
    });
  }

  /**
   * 执行摘要生成
   * @param {Object} input - 输入数据
   * @param {string} input.query - 用户查询
   * @param {Array} input.searchResults - 搜索结果
   * @param {string} [input.summaryType] - 摘要类型
   * @returns {Promise<Object>} - 摘要结果
   */
  async _execute(input) {
    const { query, searchResults, summaryType = 'general' } = input;

    if (!query) {
      throw new Error('Query is required');
    }

    if (!searchResults || searchResults.length === 0) {
      return {
        summary: 'No search results to summarize.',
        type: summaryType,
        hasResults: false
      };
    }

    this.log('info', `Generating ${summaryType} summary for ${searchResults.length} results`);

    // 构建 prompt
    const prompt = this._buildPrompt(query, searchResults, summaryType);

    // 调用 AI 生成摘要
    let summary;
    try {
      summary = await this._callAI(prompt, summaryType);
    } catch (err) {
      this.log('warn', `AI call failed: ${err.message}, falling back to basic summary`);
      summary = this._generateBasicSummary(searchResults, query);
    }

    return {
      summary,
      type: summaryType,
      hasResults: true,
      resultCount: searchResults.length,
      query
    };
  }

  /**
   * 构建 AI prompt
   * @param {string} query - 用户查询
   * @param {Array} searchResults - 搜索结果
   * @param {string} summaryType - 摘要类型
   * @returns {string} - Prompt
   */
  _buildPrompt(query, searchResults, summaryType) {
    const snippets = searchResults.slice(0, 10).map((result, idx) => {
      let snippet = `[${idx + 1}] ${result.file}:${result.line}`;
      if (result.matchType) {
        snippet += ` (${result.matchType})`;
      }
      snippet += `\n\`\`\`${result.language}\n${result.snippet}\n\`\`\``;
      return snippet;
    }).join('\n\n');

    let instruction;

    switch (summaryType) {
      case 'explanation':
        instruction = `Please explain what these code snippets do and how they relate to the user's question.
Provide a clear, educational explanation suitable for developers who may not be familiar with this codebase.
Focus on the logic, design patterns, and key concepts being used.`;
        break;

      case 'usage':
        instruction = `Please analyze these code snippets and explain how to use the functionality they demonstrate.
Provide practical examples and guidance on:
- How to call these functions/methods
- What parameters they expect
- What they return
- Any important considerations or caveats`;
        break;

      case 'architecture':
        instruction = `Please analyze these code snippets from an architectural perspective.
Describe:
- The overall structure and organization
- Key components and their relationships
- Design patterns being used
- Data flow and dependencies`;
        break;

      case 'debug':
        instruction = `Please analyze these code snippets with a focus on debugging.
Identify:
- Potential issues or bugs
- Error handling patterns
- Edge cases that might cause problems
- Suggestions for improvement`;
        break;

      default:
        instruction = `Please summarize what these code snippets reveal about the user's question.
Provide a clear, high-level explanation of the relevant logic, configuration, or data flow.
Do not repeat the code lines verbatim, but refer to them by their index when necessary.`;
    }

    return `The user asked: "${query}"

I found the following code snippets in the project:

${snippets}

${instruction}`;
  }

  /**
   * 调用 AI 生成摘要
   * @param {string} prompt - Prompt
   * @param {string} summaryType - 摘要类型
   * @returns {Promise<string>} - 摘要文本
   */
  async _callAI(prompt, summaryType) {
    this._initOpenAI();

    const systemPrompt = this._getSystemPrompt(summaryType);

    const response = await this.openai.chat.completions.create({
      model: this.config.model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: prompt }
      ],
      max_tokens: this.config.maxTokens,
      temperature: this.config.temperature
    });

    return response.choices[0].message.content.trim();
  }

  /**
   * 获取系统 prompt
   * @param {string} summaryType - 摘要类型
   * @returns {string} - 系统 prompt
   */
  _getSystemPrompt(summaryType) {
    const basePrompt = 'You are an expert software engineer helping developers understand code.';

    const typePrompts = {
      explanation: `${basePrompt} You excel at explaining complex code in simple, clear terms.`,
      usage: `${basePrompt} You specialize in creating practical documentation and usage examples.`,
      architecture: `${basePrompt} You have deep expertise in software architecture and design patterns.`,
      debug: `${basePrompt} You are skilled at identifying bugs and potential issues in code.`,
      general: `${basePrompt} You provide helpful, concise summaries of code functionality.`
    };

    return typePrompts[summaryType] || typePrompts.general;
  }

  /**
   * 生成基础摘要（无 AI 时的回退方案）
   * @param {Array} searchResults - 搜索结果
   * @param {string} query - 用户查询
   * @returns {string} - 基础摘要
   */
  _generateBasicSummary(searchResults, query) {
    const fileGroups = {};
    for (const result of searchResults) {
      if (!fileGroups[result.file]) {
        fileGroups[result.file] = [];
      }
      fileGroups[result.file].push(result);
    }

    const files = Object.keys(fileGroups);
    let summary = `Found ${searchResults.length} match(es) for "${query}" in ${files.length} file(s):\n\n`;

    for (const [file, results] of Object.entries(fileGroups)) {
      summary += `**${file}**\n`;
      for (const result of results.slice(0, 3)) {
        summary += `  - Line ${result.line}: ${result.lineContent.trim().substring(0, 80)}`;
        if (result.lineContent.length > 80) summary += '...';
        summary += '\n';
      }
      if (results.length > 3) {
        summary += `  ... and ${results.length - 3} more matches\n`;
      }
      summary += '\n';
    }

    return summary;
  }

  /**
   * 生成代码文档
   * @param {Object} codeInfo - 代码信息
   * @returns {Promise<string>} - 文档
   */
  async generateDocumentation(codeInfo) {
    const { code, language, context } = codeInfo;

    const prompt = `Please generate documentation for the following ${language} code:

\`\`\`${language}
${code}
\`\`\`

${context ? `Context: ${context}` : ''}

Generate clear, concise documentation including:
- Brief description of what the code does
- Parameters and their types (if applicable)
- Return value (if applicable)
- Usage example`;

    try {
      return await this._callAI(prompt, 'documentation');
    } catch (err) {
      this.log('error', `Documentation generation failed: ${err.message}`);
      return 'Documentation generation failed.';
    }
  }
}

module.exports = SummaryAgent;
