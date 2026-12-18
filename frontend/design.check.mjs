import { globSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path/posix';
import ts from 'typescript';

const layers = ['shared', 'entities', 'features', 'widgets', 'pages', 'app'];

function allowed(file, specifier) {
  const [root, layer, slice] = file.split('/');
  if (specifier === 'livekit-client') return file === 'media.ts';
  if (!specifier.startsWith('.')) {
    return root !== 'signaliki' || specifier === 'react';
  }
  const path = join(dirname(file), specifier);
  const [target, group, part, internal] = path.split('/');
  if (target === 'signaliki') {
    if (root === 'signaliki' && (layer === group || group === 'theme.css'))
      return true;
    return !!group && !part && !group.includes('.');
  }
  if (root === 'signaliki') return false;
  if (root !== 'design-preview') return target !== 'design-preview';
  if (target !== 'design-preview')
    return layer === 'shared' && path === 'language';
  if (layer === group)
    return layer === 'app' || layer === 'shared' || slice === part;
  return (
    layers.includes(group) &&
    layers.indexOf(group) < layers.indexOf(layer) &&
    !internal
  );
}

// Check all entry points, including type-only imports and unused slices.
const violations = [];
for (const file of globSync('**/*.{tsx,ts,css}', { cwd: 'src' })) {
  const source = readFileSync(join('src', file), 'utf8');
  if (file.endsWith('.tsx')) {
    const node = ts.createSourceFile(file, source, ts.ScriptTarget.Latest);
    function inspect(part) {
      if (
        (ts.isImportDeclaration(part) || ts.isExportDeclaration(part)) &&
        part.moduleSpecifier &&
        ts.isStringLiteral(part.moduleSpecifier) &&
        /^(api|media)(\.ts)?$/.test(
          join(dirname(file), part.moduleSpecifier.text)
        ) &&
        !(ts.isImportDeclaration(part)
          ? part.importClause?.isTypeOnly
          : part.isTypeOnly)
      ) {
        violations.push(file + ' → move transport access into a hook');
      }
      if (
        ts.isCallExpression(part) &&
        (part.expression.getText(node) === 'fetch' ||
          part.expression.getText(node) === 'window.fetch')
      ) {
        violations.push(file + ' → fetch');
      }
      ts.forEachChild(part, inspect);
    }
    inspect(node);
  }
  const imports = file.endsWith('.css')
    ? [...source.matchAll(/@import\s+['"]([^'"]+)/g)].map((m) => m[1])
    : ts
        .preProcessFile(source, true, true)
        .importedFiles.map((f) => f.fileName);
  for (const specifier of imports) {
    if (!allowed(file, specifier)) violations.push(file + ' → ' + specifier);
  }
}
if (violations.length)
  throw new Error('Invalid design imports\n' + violations.join('\n'));
