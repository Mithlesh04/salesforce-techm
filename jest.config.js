/** @type {import('ts-jest').JestConfigWithTsJest} */
module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/tests'],
  testMatch: ['**/*.test.ts'],
  transform: {
    '^.+\\.tsx?$': [
      'ts-jest',
      {
        // Allow tests to import from src/ which is excluded in tsconfig.json
        tsconfig: { rootDir: '.' },
      },
    ],
  },
  collectCoverageFrom: [
    'src/**/*.ts',
    '!src/server.ts', // exclude entry point
  ],
  coverageDirectory: 'coverage',
  coverageReporters: ['text', 'lcov'],
};
