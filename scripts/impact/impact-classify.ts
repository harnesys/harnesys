import ts from 'typescript';
import { isExportedNode } from './impact-graph.ts';

export type ChangeKind =
  | 'signature'
  | 'removal'
  | 'moved'
  | 'body'
  | 'contract'
  | 'wiring'
  | 'added-member'
  | 'added-export';

export interface DeclChange {
  readonly symbol: string;
  readonly member: string;
  readonly kind: ChangeKind;
  readonly weight: number;
  readonly scope: DeclScope;
}

type DeclScope = 'module' | 'class' | 'interface';
type DeclForm = 'class' | 'interface' | 'function' | 'type' | 'enum' | 'const';

interface DeclInfo {
  readonly member: string;
  readonly root: string;
  readonly scope: DeclScope;
  readonly form: DeclForm;
  readonly header: string;
  readonly body: string;
}

const normalize = (text: string) =>
  text
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1 ')
    .replace(/\s+/g, ' ')
    .trim();

const memberNameOf = (node: ts.Node): string | undefined => {
  if (ts.isConstructorDeclaration(node)) {
    return 'constructor';
  }
  if (
    ts.isMethodDeclaration(node) ||
    ts.isPropertyDeclaration(node) ||
    ts.isGetAccessorDeclaration(node) ||
    ts.isSetAccessorDeclaration(node) ||
    ts.isMethodSignature(node) ||
    ts.isPropertySignature(node)
  ) {
    const name = node.name;
    if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) {
      return name.text;
    }
  }
  return undefined;
};

const bodyOf = (node: ts.Node): ts.Node | undefined => {
  if (
    ts.isFunctionDeclaration(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isConstructorDeclaration(node) ||
    ts.isGetAccessorDeclaration(node) ||
    ts.isSetAccessorDeclaration(node) ||
    ts.isArrowFunction(node) ||
    ts.isFunctionExpression(node)
  ) {
    return node.body;
  }
  return undefined;
};

const splitMember = (source: ts.SourceFile, member: ts.Node) => {
  const start = member.getStart(source);
  const end = member.getEnd();
  const body = bodyOf(member);
  if (body) {
    return {
      header: source.text.slice(start, body.getStart(source)),
      body: source.text.slice(body.getStart(source), end),
    };
  }
  return { header: source.text.slice(start, end), body: '' };
};

export const collectDeclarations = (fileName: string, text: string): Map<string, DeclInfo> => {
  const source = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, false);
  const out = new Map<string, DeclInfo>();

  const add = (
    member: string,
    root: string,
    scope: DeclScope,
    form: DeclForm,
    header: string,
    body: string,
  ) => {
    out.set(member, { member, root, scope, form, header: normalize(header), body: normalize(body) });
  };

  const addMembers = (root: string, members: readonly ts.Node[], scope: DeclScope, form: DeclForm) => {
    for (const member of members) {
      const name = memberNameOf(member);
      if (!name) {
        continue;
      }
      const split = splitMember(source, member);
      add(`${root}.${name}`, root, scope, form, split.header, split.body);
    }
  };

  for (const statement of source.statements) {
    const start = statement.getStart(source);
    const end = statement.getEnd();

    if (ts.isClassDeclaration(statement) && statement.name) {
      const root = statement.name.text;
      const brace = source.text.indexOf('{', start);
      add(root, root, 'class', 'class', source.text.slice(start, brace === -1 ? end : brace), '');
      addMembers(root, statement.members, 'class', 'class');
      continue;
    }
    if (ts.isInterfaceDeclaration(statement)) {
      const root = statement.name.text;
      const brace = source.text.indexOf('{', start);
      add(root, root, 'interface', 'interface', source.text.slice(start, brace === -1 ? end : brace), '');
      addMembers(root, statement.members, 'interface', 'interface');
      continue;
    }
    if (ts.isFunctionDeclaration(statement) && statement.name) {
      const root = statement.name.text;
      const split = splitMember(source, statement);
      add(root, root, 'module', 'function', split.header, split.body);
      continue;
    }
    if (ts.isTypeAliasDeclaration(statement) || ts.isEnumDeclaration(statement)) {
      const form = ts.isTypeAliasDeclaration(statement) ? 'type' : 'enum';
      add(statement.name.text, statement.name.text, 'module', form, source.text.slice(start, end), '');
      continue;
    }
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name) && isExportedNode(statement)) {
          add(
            declaration.name.text,
            declaration.name.text,
            'module',
            'const',
            source.text.slice(start, end),
            '',
          );
        }
      }
    }
  }

  return out;
};

const classifyAddition = (decl: DeclInfo): DeclChange => {
  if (decl.scope === 'interface') {
    return {
      symbol: decl.root,
      member: decl.member,
      kind: 'added-member',
      weight: 0.25,
      scope: decl.scope,
    };
  }
  if (decl.member.includes('.')) {
    return { symbol: decl.root, member: decl.member, kind: 'added-member', weight: 0, scope: decl.scope };
  }
  return { symbol: decl.root, member: decl.member, kind: 'added-export', weight: 0, scope: decl.scope };
};

type KeyKind = 'value' | 'optional' | 'required';

const objectKeysOf = (text: string): Map<string, KeyKind> => {
  const keys = new Map<string, KeyKind>();
  const source = ts.createSourceFile('probe.ts', text, ts.ScriptTarget.Latest, false);
  const visit = (node: ts.Node) => {
    if (ts.isPropertyAssignment(node)) {
      const name = node.name;
      if (ts.isIdentifier(name) || ts.isStringLiteral(name)) {
        keys.set(name.text, 'value');
      }
    } else if (ts.isPropertySignature(node) || ts.isMethodSignature(node)) {
      const name = node.name;
      if (ts.isIdentifier(name) || ts.isStringLiteral(name)) {
        keys.set(name.text, node.questionToken === undefined ? 'required' : 'optional');
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return keys;
};

const isAdditiveGrowth = (before: string, after: string) => {
  const beforeKeys = objectKeysOf(before);
  const afterKeys = objectKeysOf(after);
  if (beforeKeys.size === 0 || afterKeys.size <= beforeKeys.size) {
    return false;
  }
  for (const key of beforeKeys.keys()) {
    if (!afterKeys.has(key)) {
      return false;
    }
  }
  for (const [key, kind] of afterKeys) {
    if (beforeKeys.has(key)) {
      continue;
    }
    if (kind === 'required') {
      return false;
    }
  }
  return true;
};

const classifyHeaderChange = (decl: DeclInfo): DeclChange => {
  if (decl.scope === 'interface') {
    return { symbol: decl.root, member: decl.member, kind: 'contract', weight: 0.5, scope: decl.scope };
  }
  if (decl.form === 'const' || decl.form === 'type') {
    return { symbol: decl.root, member: decl.member, kind: 'body', weight: 0.6, scope: decl.scope };
  }
  if (decl.member.endsWith('.constructor')) {
    return { symbol: decl.root, member: decl.member, kind: 'signature', weight: 0.45, scope: decl.scope };
  }
  const weight = decl.scope === 'class' ? 0.7 : 1;
  return { symbol: decl.root, member: decl.member, kind: 'signature', weight, scope: decl.scope };
};

const moduleSyntaxSignature = (text: string) => {
  const source = ts.createSourceFile('probe.ts', text, ts.ScriptTarget.Latest, false);
  let signature = '';
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)) {
      signature += normalize(statement.getText(source));
    }
  }
  return signature;
};

export const classifyChanges = (
  fileName: string,
  oldText: string | null,
  newText: string | null,
): DeclChange[] => {
  const changes: DeclChange[] = [];
  if (newText === null) {
    return changes;
  }

  const before = oldText === null ? new Map<string, DeclInfo>() : collectDeclarations(fileName, oldText);
  const after = collectDeclarations(fileName, newText);

  for (const [key, decl] of after) {
    const previous = before.get(key);
    if (!previous) {
      changes.push(classifyAddition(decl));
      continue;
    }
    if (previous.header !== decl.header) {
      if (isAdditiveGrowth(previous.header, decl.header)) {
        changes.push({
          symbol: decl.root,
          member: decl.member,
          kind: 'added-member',
          weight: 0,
          scope: decl.scope,
        });
        continue;
      }
      changes.push(classifyHeaderChange(decl));
      continue;
    }
    if (previous.body !== decl.body) {
      changes.push({ symbol: decl.root, member: key, kind: 'body', weight: 0.6, scope: decl.scope });
    }
  }

  for (const [key, decl] of before) {
    if (!after.has(key)) {
      changes.push({ symbol: decl.root, member: key, kind: 'removal', weight: 0.9, scope: decl.scope });
    }
  }

  if (changes.length === 0 && oldText !== null && normalize(oldText) !== normalize(newText)) {
    const wiringFile = fileName.endsWith('.module.ts');
    const moduleOnly = moduleSyntaxSignature(oldText) === moduleSyntaxSignature(newText);
    changes.push({
      symbol: '',
      member: moduleOnly ? '<module imports/exports>' : '<module scope>',
      kind: wiringFile ? 'wiring' : moduleOnly ? 'added-export' : 'body',
      weight: wiringFile ? 0.5 : moduleOnly ? 0 : 0.5,
      scope: 'module',
    });
  }

  return changes;
};
