/**
 * 文件操作工具函数
 */
const fs = require('fs');
const path = require('path');

/**
 * 默认忽略的目录
 */
const DEFAULT_IGNORE_DIRS = new Set([
  'node_modules',
  'vendor',
  'third_party',
  '.git',
  'dist',
  'build',
  'coverage',
  '.next',
  '.nuxt',
  '__pycache__',
  '.cache',
  '.vscode',
  '.idea'
]);

/**
 * 允许的代码文件扩展名
 */
const CODE_EXTENSIONS = new Set([
  '.js', '.ts', '.jsx', '.tsx', '.mjs', '.cjs',
  '.py', '.pyw',
  '.go',
  '.java', '.kt', '.scala',
  '.c', '.cpp', '.cc', '.h', '.hpp',
  '.cs',
  '.rb', '.erb',
  '.php',
  '.swift',
  '.rs',
  '.sh', '.bash', '.zsh',
  '.yaml', '.yml',
  '.json',
  '.toml', '.ini', '.cfg',
  '.md', '.txt', '.rst',
  '.sql',
  '.graphql', '.gql',
  '.vue', '.svelte',
  '.html', '.htm', '.css', '.scss', '.sass', '.less'
]);

/**
 * 最大文件大小 (1MB)
 */
const MAX_FILE_SIZE = 1024 * 1024;

/**
 * 递归遍历目录
 * @param {string} dir - 目录路径
 * @param {Object} options - 配置选项
 * @returns {Promise<string[]>} - 文件路径列表
 */
async function walkDirectory(dir, options = {}) {
  const {
    ignoreDirs = DEFAULT_IGNORE_DIRS,
    extensions = CODE_EXTENSIONS,
    maxFileSize = MAX_FILE_SIZE,
    includeHidden = false
  } = options;

  const fileList = [];

  async function walk(currentDir) {
    let entries;
    try {
      entries = await fs.promises.readdir(currentDir, { withFileTypes: true });
    } catch (err) {
      // 无法读取目录，跳过
      return;
    }

    for (const entry of entries) {
      // 跳过隐藏文件/目录（除非明确包含）
      if (!includeHidden && entry.name.startsWith('.') && entry.name !== '.env') {
        continue;
      }

      const fullPath = path.join(currentDir, entry.name);

      if (entry.isDirectory()) {
        if (!ignoreDirs.has(entry.name)) {
          await walk(fullPath);
        }
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();

        // 检查是否是允许的扩展名
        if (extensions.has(ext)) {
          try {
            const stats = await fs.promises.stat(fullPath);
            if (stats.size <= maxFileSize) {
              fileList.push(fullPath);
            }
          } catch {
            // 无法获取文件信息，跳过
          }
        }
      }
    }
  }

  await walk(dir);
  return fileList;
}

/**
 * 读取文件内容
 * @param {string} filePath - 文件路径
 * @returns {Promise<string|null>} - 文件内容或 null
 */
async function readFileContent(filePath) {
  try {
    const content = await fs.promises.readFile(filePath, 'utf8');
    return content;
  } catch {
    return null;
  }
}

/**
 * 获取文件的相对路径
 * @param {string} filePath - 绝对文件路径
 * @param {string} baseDir - 基础目录
 * @returns {string} - 相对路径
 */
function getRelativePath(filePath, baseDir) {
  return path.relative(baseDir, filePath);
}

/**
 * 检查文件是否存在
 * @param {string} filePath - 文件路径
 * @returns {Promise<boolean>}
 */
async function fileExists(filePath) {
  try {
    await fs.promises.access(filePath, fs.constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * 获取文件扩展名对应的语言
 * @param {string} ext - 文件扩展名
 * @returns {string} - 语言名称
 */
function getLanguageByExtension(ext) {
  const languageMap = {
    '.js': 'javascript',
    '.jsx': 'javascript',
    '.mjs': 'javascript',
    '.cjs': 'javascript',
    '.ts': 'typescript',
    '.tsx': 'typescript',
    '.py': 'python',
    '.pyw': 'python',
    '.go': 'go',
    '.java': 'java',
    '.kt': 'kotlin',
    '.scala': 'scala',
    '.c': 'c',
    '.cpp': 'cpp',
    '.cc': 'cpp',
    '.h': 'c',
    '.hpp': 'cpp',
    '.cs': 'csharp',
    '.rb': 'ruby',
    '.erb': 'erb',
    '.php': 'php',
    '.swift': 'swift',
    '.rs': 'rust',
    '.sh': 'bash',
    '.bash': 'bash',
    '.zsh': 'zsh',
    '.yaml': 'yaml',
    '.yml': 'yaml',
    '.json': 'json',
    '.toml': 'toml',
    '.ini': 'ini',
    '.cfg': 'ini',
    '.md': 'markdown',
    '.txt': 'text',
    '.rst': 'rst',
    '.sql': 'sql',
    '.graphql': 'graphql',
    '.gql': 'graphql',
    '.vue': 'vue',
    '.svelte': 'svelte',
    '.html': 'html',
    '.htm': 'html',
    '.css': 'css',
    '.scss': 'scss',
    '.sass': 'sass',
    '.less': 'less'
  };

  return languageMap[ext.toLowerCase()] || 'unknown';
}

module.exports = {
  walkDirectory,
  readFileContent,
  getRelativePath,
  fileExists,
  getLanguageByExtension,
  DEFAULT_IGNORE_DIRS,
  CODE_EXTENSIONS,
  MAX_FILE_SIZE
};
