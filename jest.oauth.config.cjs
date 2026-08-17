module.exports = {
  testEnvironment: 'node',
  testMatch: ['<rootDir>/tests/oauth-reconnect/**/*.spec.ts'],
  transform: {
    '^.+\\.tsx?$': [
      'ts-jest',
      {
        tsconfig: {
          esModuleInterop: true,
          module: 'commonjs',
          target: 'es2022',
        },
      },
    ],
  },
};
