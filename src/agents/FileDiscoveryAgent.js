/**
 * FileDiscoveryAgent - 文件发现 Agent
 * 负责递归遍历目录，发现符合条件的代码文件
 */
const BaseAgent = require('./BaseAgent');
const { walkDirectory, getLanguageByExtension, DEFAULT_IGNORE_DIRS, CODE_EXTENSIONS } = require('../utils/fileUtils');
const path = require('path');

class FileDiscoveryAgent extends BaseAgent {
  constructor(options = {}) {
    super('FileDiscoveryAgent', options);

    this.config = {
      ignoreDirs: options.ignoreDirs || DEFAULT_IGNORE_DIRS,
      extensions: options.extensions || CODE_EXTENSIONS,
      maxFileSize: options.maxFileSize || 1024 * 1024,
      includeHidden: options.includeHidden || false,
      ...options
    };
  }

  /**
   * 执行文件发现
   * @param {Object} input - 输入配置
   * @param {string} input.directory - 目标目录
   * @param {string[]} [input.includePatterns] - 包含模式
   * @param {string[]} [input.excludePatterns] - 排除模式
   * @returns {Promise<Object>} - 发现的文件信息
   */
  async _execute(input) {
    const { directory, includePatterns = [], excludePatterns = [] } = input;

    if (!directory) {
      throw new Error('Directory is required');
    }

    this.log('info', `Scanning directory: ${directory}`);

    // 获取文件列表
    const files = await walkDirectory(directory, {
      ignoreDirs: this.config.ignoreDirs,
      extensions: this.config.extensions,
      maxFileSize: this.config.maxFileSize,
      includeHidden: this.config.includeHidden
    });

    this.log('info', `Found ${files.length} files`);

    // 应用包含/排除模式
    let filteredFiles = files;

    if (includePatterns.length > 0) {
      filteredFiles = filteredFiles.filter(file => {
        const relativePath = path.relative(directory, file);
        return includePatterns.some(pattern => this._matchPattern(relativePath, pattern));
      });
    }

    if (excludePatterns.length > 0) {
      filteredFiles = filteredFiles.filter(file => {
        const relativePath = path.relative(directory, file);
        return !excludePatterns.some(pattern => this._matchPattern(relativePath, pattern));
      });
    }

    // 按语言分组统计
    const filesByLanguage = this._groupByLanguage(filteredFiles);
    const filesByDirectory = this._groupByDirectory(filteredFiles, directory);

    this.log('info', `Filtered to ${filteredFiles.length} files`);

    return {
      directory,
      totalFiles: filteredFiles.length,
      files: filteredFiles.map(f => ({
        path: f,
        relativePath: path.relative(directory, f),
        language: getLanguageByExtension(path.extname(f))
      })),
      byLanguage: filesByLanguage,
      byDirectory: filesByDirectory
    };
  }

  /**
   * 简单的模式匹配
   * @param {string} filePath - 文件路径
   * @param {string} pattern - 匹配模式
   * @returns {boolean}
   */
  _matchPattern(filePath, pattern) {
    // 简单的 glob 风格匹配
    const regexPattern = pattern
      .replace(/\./g, '\\.')
      .replace(/\*/g, '.*')
      .replace(/\?/g, '.');
    return new RegExp(regexPattern, 'i').test(filePath);
  }

  /**
   * 按语言分组文件
   * @param {string[]} files - 文件列表
   * @returns {Object} - 按语言分组的结果
   */
  _groupByLanguage(files) {
    const groups = {};
    for (const file of files) {
      const ext = path.extname(file);
      const language = getLanguageByExtension(ext);
      if (!groups[language]) {
        groups[language] = [];
      }
      groups[language].push(file);
    }

    // 转换为统计信息
    const stats = {};
    for (const [lang, langFiles] of Object.entries(groups)) {
      stats[lang] = {
        count: langFiles.length,
        percentage: ((langFiles.length / files.length) * 100).toFixed(1) + '%'
      };
    }
    return stats;
  }

  /**
   * 按目录分组文件
   * @param {string[]} files - 文件列表
   * @param {string} baseDir - 基础目录
   * @returns {Object} - 按目录分组的结果
   */
  _groupByDirectory(files, baseDir) {
    const groups = {};
    for (const file of files) {
      const relativePath = path.relative(baseDir, file);
      const dir = path.dirname(relativePath);
      const topDir = dir.split(path.sep)[0] || '.';

      if (!groups[topDir]) {
        groups[topDir] = 0;
      }
      groups[topDir]++;
    }
    return groups;
  }

  /**
   * 获取目录结构树
   * @param {string} directory - 目录路径
   * @param {number} maxDepth - 最大深度
   * @returns {Promise<Object>} - 目录树
   */
  async getDirectoryTree(directory, maxDepth = 3) {
    const fs = require('fs').promises;

    async function buildTree(dir, depth) {
      if (depth > maxDepth) return null;

      const tree = {
        name: path.basename(dir),
        type: 'directory',
        children: []
      };

      try {
        const entries = await fs.readdir(dir, { withFileTypes: true });

        for (const entry of entries) {
          if (entry.name.startsWith('.') && entry.name !== '.env') continue;
          if (DEFAULT_IGNORE_DIRS.has(entry.name)) continue;

          if (entry.isDirectory()) {
            const childTree = await buildTree(path.join(dir, entry.name), depth + 1);
            if (childTree) {
              tree.children.push(childTree);
            }
          } else {
            tree.children.push({
              name: entry.name,
              type: 'file'
            });
          }
        }

        // 限制每个目录显示的子项数量
        if (tree.children.length > 20) {
          tree.children = tree.children.slice(0, 20);
          tree.children.push({ name: '...', type: 'more' });
        }
      } catch (err) {
        // 无法读取目录
      }

      return tree;
    }

    return buildTree(directory, 0);
  }
}

module.exports = FileDiscoveryAgent;
