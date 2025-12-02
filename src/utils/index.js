/**
 * Utils 模块导出
 */
const fileUtils = require('./fileUtils');
const searchUtils = require('./searchUtils');

module.exports = {
  ...fileUtils,
  ...searchUtils
};
