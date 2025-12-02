#!/usr/bin/env node

/**
 * CAI - Code Agent Intelligence
 * 一个基于 Agent 架构的代码搜索工具
 */

const minimist = require('minimist');
const path = require('path');
const { AgentOrchestrator } = require('./src/agents');
const { SearchStrategy } = require('./src/utils/searchUtils');

// 颜色代码
const colors = {
  reset: '\x1b[0m',
  bright: '\x1b[1m',
  dim: '\x1b[2m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  magenta: '\x1b[35m',
  cyan: '\x1b[36m'
};

/**
 * 打印彩色文本
 */
function colorize(text, color) {
  return `${colors[color] || ''}${text}${colors.reset}`;
}

/**
 * 打印使用帮助
 */
function printHelp() {
  console.log(`
${colorize('CAI - Code Agent Intelligence', 'bright')}
${colorize('一个基于 Agent 架构的代码搜索工具', 'dim')}

${colorize('用法:', 'yellow')}
  cai <query> [options]

${colorize('选项:', 'yellow')}
  -d, --dir <path>       搜索目录 (默认: 当前目录)
  -n, --max <number>     最大结果数 (默认: 10)
  -w, --window <number>  上下文行数 (默认: 3)
  -s, --strategy <type>  搜索策略: exact, fuzzy, regex, semantic (默认: exact)
  -t, --type <type>      摘要类型: general, explanation, usage, architecture, debug
  --no-summary           禁用 AI 摘要
  --case-sensitive       区分大小写
  --whole-word           全词匹配
  -v, --verbose          显示详细日志
  -h, --help             显示帮助信息
  --version              显示版本号

${colorize('示例:', 'yellow')}
  cai "handleError"                    # 搜索 handleError
  cai "async function" -s regex        # 使用正则搜索
  cai "database" -t architecture       # 生成架构分析摘要
  cai "login" -d ./src -n 20           # 在 src 目录搜索，返回 20 条结果

${colorize('搜索策略说明:', 'yellow')}
  exact     精确匹配 (默认)
  fuzzy     模糊匹配，按 token 拆分
  regex     正则表达式匹配
  semantic  语义搜索，识别函数/类/变量定义

${colorize('摘要类型说明:', 'yellow')}
  general      通用摘要 (默认)
  explanation  详细解释代码功能
  usage        使用方法和示例
  architecture 架构分析
  debug        调试建议和问题识别
`);
}

/**
 * 打印版本信息
 */
function printVersion() {
  const pkg = require('./package.json');
  console.log(`cai version ${pkg.version}`);
}

/**
 * 格式化搜索结果
 */
function formatResults(result, options = {}) {
  const { showSnippets = true, maxSnippetLines = 7 } = options;

  console.log();
  console.log(colorize('━'.repeat(60), 'dim'));
  console.log(colorize(`查询: "${result.query}"`, 'bright'));
  console.log(colorize(`目录: ${result.directory}`, 'dim'));
  console.log(colorize(`耗时: ${result.duration}ms`, 'dim'));
  console.log(colorize('━'.repeat(60), 'dim'));
  console.log();

  // 显示文件统计
  console.log(colorize(`📁 扫描文件: ${result.files.total}`, 'cyan'));
  const languages = Object.entries(result.files.byLanguage)
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 5);
  for (const [lang, stats] of languages) {
    console.log(colorize(`   ${lang}: ${stats.count} (${stats.percentage})`, 'dim'));
  }
  console.log();

  // 显示搜索结果
  console.log(colorize(`🔍 找到 ${result.search.totalMatches} 个匹配`, 'green'));
  console.log(colorize(`   策略: ${result.search.strategy}`, 'dim'));
  console.log();

  if (result.search.results.length === 0) {
    console.log(colorize('没有找到匹配的结果。', 'yellow'));
    return;
  }

  // 显示每个结果
  for (let i = 0; i < result.search.results.length; i++) {
    const r = result.search.results[i];
    let header = `[${i + 1}] ${colorize(r.file, 'cyan')}:${colorize(r.line.toString(), 'yellow')}`;
    if (r.matchType) {
      header += ` ${colorize(`(${r.matchType})`, 'magenta')}`;
    }
    if (r.relevanceScore) {
      header += ` ${colorize(`[${(r.relevanceScore * 100).toFixed(0)}%]`, 'dim')}`;
    }
    console.log(header);

    if (showSnippets) {
      const snippetLines = r.snippet.split('\n').slice(0, maxSnippetLines);
      console.log(colorize('┌' + '─'.repeat(58) + '┐', 'dim'));
      for (const line of snippetLines) {
        const truncated = line.length > 56 ? line.substring(0, 53) + '...' : line;
        console.log(colorize('│ ', 'dim') + truncated);
      }
      if (r.snippet.split('\n').length > maxSnippetLines) {
        console.log(colorize('│ ...', 'dim'));
      }
      console.log(colorize('└' + '─'.repeat(58) + '┘', 'dim'));
    }
    console.log();
  }

  // 显示摘要
  if (result.summary) {
    console.log(colorize('━'.repeat(60), 'dim'));
    console.log(colorize('📝 AI 摘要:', 'bright'));
    console.log();
    console.log(result.summary);
    console.log();
  }
}

/**
 * 主函数
 */
async function main() {
  const args = minimist(process.argv.slice(2), {
    string: ['d', 's', 't'],
    boolean: ['help', 'version', 'verbose', 'case-sensitive', 'whole-word', 'no-summary'],
    alias: {
      d: 'dir',
      n: 'max',
      w: 'window',
      s: 'strategy',
      t: 'type',
      v: 'verbose',
      h: 'help'
    },
    default: {
      d: process.cwd(),
      n: 10,
      w: 3,
      s: 'exact',
      t: 'general'
    }
  });

  // 显示帮助
  if (args.help) {
    printHelp();
    process.exit(0);
  }

  // 显示版本
  if (args.version) {
    printVersion();
    process.exit(0);
  }

  // 获取查询
  const query = args._.join(' ').trim();
  if (!query) {
    console.error(colorize('错误: 请提供搜索查询。', 'red'));
    console.log('使用 --help 查看帮助信息。');
    process.exit(1);
  }

  // 验证搜索策略
  const validStrategies = Object.values(SearchStrategy);
  if (!validStrategies.includes(args.strategy)) {
    console.error(colorize(`错误: 无效的搜索策略 "${args.strategy}"`, 'red'));
    console.log(`有效策略: ${validStrategies.join(', ')}`);
    process.exit(1);
  }

  // 创建编排器
  const orchestrator = new AgentOrchestrator({
    searchStrategy: args.strategy,
    maxResults: parseInt(args.max, 10),
    contextLines: parseInt(args.window, 10),
    caseSensitive: args['case-sensitive'],
    wholeWord: args['whole-word'],
    enableSummary: !args['no-summary'],
    summaryType: args.type,
    verbose: args.verbose
  });

  // 获取目录的绝对路径
  const directory = path.resolve(args.dir);

  console.log();
  console.log(colorize('🤖 CAI - Code Agent Intelligence', 'bright'));
  console.log(colorize(`正在搜索 "${query}"...`, 'dim'));

  try {
    // 执行搜索
    const response = await orchestrator.execute({
      query,
      directory,
      options: {
        summaryType: args.type
      }
    });

    if (response.success && response.result) {
      formatResults(response.result, {
        showSnippets: true,
        maxSnippetLines: 7
      });
    } else {
      console.error(colorize(`搜索失败: ${response.error || '未知错误'}`, 'red'));
      process.exit(1);
    }

  } catch (err) {
    console.error(colorize(`错误: ${err.message}`, 'red'));
    if (args.verbose) {
      console.error(err.stack);
    }
    process.exit(1);
  }
}

// 运行
main().catch(err => {
  console.error(colorize(`致命错误: ${err.message}`, 'red'));
  process.exit(1);
});
