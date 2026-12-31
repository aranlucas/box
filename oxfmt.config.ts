import { format } from '@aranlucas/oxforge/format';

export default format({
  singleQuote: true,
  sortPackageJson: false,
  ignorePatterns: ['apps/app/app.json', 'apps/app/CHANGELOG.md', 'packages/label/src/fonts/**'],
});
