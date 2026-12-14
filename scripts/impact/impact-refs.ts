import ts from 'typescript';

export interface SymbolRef {
  readonly module: string | undefined;
  readonly symbol: string;
}

export interface DeclReferences {
  readonly path: string;
  readonly refs: readonly SymbolRef[];
}

const nameOf = (node: ts.Node): ts.Node | undefined => (node as { name?: ts.Node }).name;

const isNamePosition = (node: ts.Node) => {
  const parent = node.parent;
  if (!parent) {
    return false;
  }
  if (nameOf(parent) === node) {
    return true;
  }
  if (ts.isImportSpecifier(parent) || ts.isExportSpecifier(parent)) {
    return true;
  }
  if (ts.isQualifiedName(parent)) {
    return parent.right === node || parent.left === node;
  }
  return false;
};

const collectBindings = (
  source: ts.SourceFile,
  resolve: (spec: string) => string | undefined,
): Map<string, SymbolRef> => {
  const bindings = new Map<string, SymbolRef>();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) {
      continue;
    }
    const target = resolve(statement.moduleSpecifier.text);
    const clause = statement.importClause;
    if (!target || !clause) {
      continue;
    }
    if (clause.name) {
      bindings.set(clause.name.text, { module: target, symbol: 'default' });
    }
    const named = clause.namedBindings;
    if (!named) {
      continue;
    }
    if (ts.isNamespaceImport(named)) {
      bindings.set(named.name.text, { module: target, symbol: '*' });
      continue;
    }
    for (const element of named.elements) {
      bindings.set(element.name.text, {
        module: target,
        symbol: (element.propertyName ?? element.name).text,
      });
    }
  }
  return bindings;
};

const collectTopLevelNames = (source: ts.SourceFile) => {
  const names = new Set<string>();
  for (const statement of source.statements) {
    if (
      (ts.isFunctionDeclaration(statement) ||
        ts.isClassDeclaration(statement) ||
        ts.isInterfaceDeclaration(statement) ||
        ts.isTypeAliasDeclaration(statement) ||
        ts.isEnumDeclaration(statement)) &&
      statement.name
    ) {
      names.add(statement.name.text);
      continue;
    }
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name)) {
          names.add(declaration.name.text);
        }
      }
    }
  }
  return names;
};

const walkRefs = (
  node: ts.Node,
  bindings: ReadonlyMap<string, SymbolRef>,
  locals: ReadonlySet<string>,
  self: string,
): SymbolRef[] => {
  const refs: SymbolRef[] = [];
  const seen = new Set<string>();
  const push = (ref: SymbolRef) => {
    const key = `${ref.module ?? ''}#${ref.symbol}`;
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    refs.push(ref);
  };

  const visit = (child: ts.Node) => {
    if (ts.isIdentifier(child) && !isNamePosition(child)) {
      const binding = bindings.get(child.text);
      const parent = child.parent;
      if (binding) {
        const accessor = parent !== undefined && ts.isPropertyAccessExpression(parent) ? parent : undefined;
        if (binding.symbol === '*' && accessor !== undefined && accessor.expression === child) {
          push({ module: binding.module, symbol: accessor.name.text });
        } else {
          push(binding);
        }
      } else if (child.text !== self && locals.has(child.text)) {
        push({ module: undefined, symbol: child.text });
      }
    }
    ts.forEachChild(child, visit);
  };
  visit(node);
  return refs;
};

const expressionLabel = (statement: ts.Statement) => {
  if (!ts.isExpressionStatement(statement)) {
    return '<module>';
  }
  const expression = statement.expression;
  if (ts.isCallExpression(expression)) {
    const [first] = expression.arguments;
    if (first && ts.isStringLiteral(first)) {
      return `${first.text}`;
    }
    if (ts.isIdentifier(expression.expression)) {
      return `${expression.expression.text}(...)`;
    }
  }
  return '<module>';
};

export const collectReferences = (
  fileName: string,
  text: string,
  resolve: (spec: string) => string | undefined,
): DeclReferences[] => {
  const source = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true);
  const bindings = collectBindings(source, resolve);
  const locals = collectTopLevelNames(source);
  const out: DeclReferences[] = [];

  for (const statement of source.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name) {
      const name = statement.name.text;
      out.push({ path: name, refs: walkRefs(statement, bindings, locals, name) });
      continue;
    }
    if (ts.isClassDeclaration(statement) && statement.name) {
      const name = statement.name.text;
      const headerRefs: SymbolRef[] = [];
      const pushHeader = (node: ts.Node) => {
        headerRefs.push(...walkRefs(node, bindings, locals, name));
      };
      for (const clause of statement.heritageClauses ?? []) {
        pushHeader(clause);
      }
      for (const modifier of statement.modifiers ?? []) {
        pushHeader(modifier);
      }
      out.push({ path: name, refs: headerRefs });
      for (const member of statement.members) {
        const memberName = nameOf(member);
        if (!memberName || !ts.isIdentifier(memberName)) {
          continue;
        }
        out.push({ path: `${name}.${memberName.text}`, refs: walkRefs(member, bindings, locals, name) });
      }
      continue;
    }
    if (ts.isInterfaceDeclaration(statement)) {
      const name = statement.name.text;
      out.push({ path: name, refs: walkRefs(statement, bindings, locals, name) });
      continue;
    }
    if (
      (ts.isTypeAliasDeclaration(statement) || ts.isEnumDeclaration(statement)) &&
      statement.name
    ) {
      const name = statement.name.text;
      out.push({ path: name, refs: walkRefs(statement, bindings, locals, name) });
      continue;
    }
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name)) {
          const name = declaration.name.text;
          out.push({ path: name, refs: walkRefs(declaration, bindings, locals, name) });
        }
      }
      continue;
    }
    out.push({
      path: expressionLabel(statement),
      refs: walkRefs(statement, bindings, locals, ''),
    });
  }

  return out;
};
