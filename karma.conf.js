const path = require('path');

module.exports = config => config.set({
  frameworks: ['jasmine', '@angular-devkit/build-angular'],
  plugins: [
    require('karma-jasmine'),
    require('karma-chrome-launcher'),
    require('karma-coverage'),
    require('karma-junit-reporter'),
    require('@angular-devkit/build-angular/plugins/karma')
  ],
  reporters: ['progress', 'junit'],
  junitReporter: {
    outputDir: path.join(__dirname, 'coverage'),
    outputFile: 'junit.xml',
    useBrowserName: false
  },
  coverageReporter: {
    dir: path.join(__dirname, 'coverage'),
    subdir: '.',
    reporters: [
      { type: 'html' },
      { type: 'lcovonly' },
      { type: 'json-summary' },
      { type: 'text-summary' }
    ]
  },
  browsers: ['ChromeHeadless'],
  singleRun: true
});
