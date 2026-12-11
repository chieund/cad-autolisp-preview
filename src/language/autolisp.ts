import * as vscode from 'vscode';

interface Token {
  type: 'open' | 'close' | 'symbol' | 'string' | 'number';
  text: string;
  start: number;
  end: number;
}

interface FunctionDef {
  name: string;
  start: number;
  end: number;
  nameStart: number;
}

interface ScanResult {
  functions: FunctionDef[];
  tokens: Token[];
  /** Offset of the first structural problem, or null when the file is balanced. */
  errorOffset: number | null;
  errorMessage: string | null;
  /** Offsets of `(` that never close. */
  openParens: number[];
}

const DEFUN_KEYWORDS = new Set(['defun', 'defun-q']);

function isSymbolChar(ch: string): boolean {
  return /[^\s()[\]{}";]/.test(ch);
}

function scan(text: string): ScanResult {
  const tokens: Token[] = [];
  const stack: number[] = [];
  let errorOffset: number | null = null;
  let errorMessage: string | null = null;
  let i = 0;

  while (i < text.length) {
    const ch = text[i];

    if (ch === ';') {
      while (i < text.length && text[i] !== '\n') {
        i++;
      }
      continue;
    }

    if (ch === '"') {
      const start = i;
      i++;
      let closed = false;
      while (i < text.length) {
        if (text[i] === '\\') {
          i += 2;
          continue;
        }
        if (text[i] === '"') {
          closed = true;
          i++;
          break;
        }
        i++;
      }
      if (!closed && errorOffset === null) {
        errorOffset = start;
        errorMessage = 'Unterminated string literal.';
      }
      tokens.push({ type: 'string', text: text.slice(start, i), start, end: i });
      continue;
    }

    if (ch === '(') {
      stack.push(i);
      tokens.push({ type: 'open', text: ch, start: i, end: i + 1 });
      i++;
      continue;
    }

    if (ch === ')') {
      if (stack.length === 0) {
        if (errorOffset === null) {
          errorOffset = i;
          errorMessage = 'Unmatched closing parenthesis.';
        }
      } else {
        const open = stack.pop()!;
        tokens.push({ type: 'close', text: ch, start: i, end: i + 1, ...{ open } } as Token);
      }
      i++;
      continue;
    }

    if (/\s/.test(ch) || ch === ',' || ch === '[' || ch === ']' || ch === '{' || ch === '}') {
      i++;
      continue;
    }

    const start = i;
    while (i < text.length && isSymbolChar(text[i])) {
      i++;
    }
    if (i === start) {
      i++;
      continue;
    }
    const word = text.slice(start, i);
    tokens.push({
      type: /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(word) ? 'number' : 'symbol',
      text: word,
      start,
      end: i,
    });
  }

  // Map open paren offsets to their matching close.
  const matches = new Map<number, number>();
  const openStack: number[] = [];
  for (const token of tokens) {
    if (token.type === 'open') {
      openStack.push(token.start);
    } else if (token.type === 'close') {
      const open = openStack.pop();
      if (open !== undefined) {
        matches.set(open, token.end);
      }
    }
  }

  const functions: FunctionDef[] = [];
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    if (token.type !== 'symbol' || !DEFUN_KEYWORDS.has(token.text.toLowerCase())) {
      continue;
    }
    if (index === 0 || tokens[index - 1].type !== 'open') {
      continue;
    }
    const nameToken = tokens[index + 1];
    if (!nameToken || nameToken.type !== 'symbol') {
      continue;
    }
    const open = tokens[index - 1].start;
    const end = matches.get(open) ?? text.length;
    functions.push({ name: nameToken.text, start: open, end, nameStart: nameToken.start });
  }

  if (errorOffset === null && stack.length > 0) {
    errorOffset = stack[stack.length - 1];
    errorMessage = `${stack.length} unclosed parenthes${stack.length === 1 ? 'is' : 'es'} — add ${stack.length} “)” at the end of the file.`;
  }

  return { functions, tokens, errorOffset, errorMessage, openParens: stack };
}

function wordAt(text: string, offset: number): { word: string; start: number; end: number } | null {
  if (offset < 0 || offset > text.length) {
    return null;
  }
  const isWord = (ch: string): boolean => /[A-Za-z0-9_*+\-/<>=!?$%&~^:.]/.test(ch);
  let start = offset;
  let end = offset;
  while (start > 0 && isWord(text[start - 1])) {
    start--;
  }
  while (end < text.length && isWord(text[end])) {
    end++;
  }
  if (start === end) {
    return null;
  }
  return { word: text.slice(start, end), start, end };
}

/* ------------------------------------------------------------- hover docs */

interface DocEntry {
  signature: string;
  description: string;
}

const DOCS: Record<string, DocEntry> = {
  defun: {
    signature: '(defun name (arguments / locals) expressions...)',
    description: 'Defines a function. Prefix the name with `c:` to expose it as an AutoCAD command, e.g. `(defun c:MYCMD ( / p) ...)`.',
  },
  'defun-q': {
    signature: '(defun-q name (arguments / locals) expressions...)',
    description: 'Like `defun`, but the function body is stored as a list and can be inspected or rebuilt at runtime.',
  },
  lambda: {
    signature: '(lambda (arguments / locals) expressions...)',
    description: 'Creates an anonymous function, usually passed to `mapcar`, `apply` or `vl-sort`.',
  },
  setq: {
    signature: '(setq symbol1 value1 [symbol2 value2]...)',
    description: 'Assigns values to variables. Returns the last assigned value.',
  },
  progn: {
    signature: '(progn expressions...)',
    description: 'Evaluates expressions in order and returns the value of the last one.',
  },
  if: {
    signature: '(if test then [else])',
    description: 'Evaluates `then` when `test` is non-nil, otherwise `else`.',
  },
  cond: {
    signature: '(cond (test1 result1...) (test2 result2...)...)',
    description: 'Multi-branch conditional; the first non-nil test wins.',
  },
  while: {
    signature: '(while test expressions...)',
    description: 'Loops while `test` is non-nil. Returns nil.',
  },
  repeat: {
    signature: '(repeat count expressions...)',
    description: 'Evaluates the body `count` times. Returns the last value.',
  },
  foreach: {
    signature: '(foreach name list expressions...)',
    description: 'Iterates over a list, binding each element to `name`.',
  },
  mapcar: {
    signature: '(mapcar function list1 [list2 ...])',
    description: 'Applies a function to the corresponding elements of one or more lists.',
  },
  apply: {
    signature: '(apply function list)',
    description: 'Calls a function with a list of arguments.',
  },
  command: {
    signature: '(command "CMD" arguments...)',
    description: 'Runs an AutoCAD command. Arguments must match the prompts (strings, points, numbers or `""` for Enter).',
  },
  'command-s': {
    signature: '(command-s "CMD" arguments...)',
    description: 'Like `command` but returns nil instead of erroring; available from AutoCAD 2015.',
  },
  'vl-cmdf': {
    signature: '(vl-cmdf "CMD" arguments...)',
    description: 'Like `command`, but evaluates all arguments before executing the command.',
  },
  entget: {
    signature: '(entget entity [application-list])',
    description: 'Returns the association list (DXF group codes) of an entity, e.g. `((0 . "LINE") (8 . "WALLS") ...)`.',
  },
  entmod: {
    signature: '(entmod entity-list)',
    description: 'Modifies an entity from a changed association list (as returned by `entget`).',
  },
  entmake: {
    signature: '(entmake entity-list)',
    description: 'Creates a new entity from an association list without using a command.',
  },
  entsel: {
    signature: '(entsel [prompt])',
    description: 'Prompts the user to pick a single entity; returns `(entity pick-point)`.',
  },
  ssget: {
    signature: '(ssget [mode] [point1 point2] [filter-list])',
    description: 'Creates a selection set, e.g. `(ssget "_X" \'((0 . "LINE") (8 . "WALLS")))`.',
  },
  sslength: {
    signature: '(sslength selection-set)',
    description: 'Returns the number of entities in a selection set.',
  },
  ssname: {
    signature: '(ssname selection-set index)',
    description: 'Returns the entity name at a zero-based index of a selection set.',
  },
  getpoint: {
    signature: '(getpoint [base-point] [prompt])',
    description: 'Prompts the user for a point and returns a list `(x y z)`.',
  },
  getdist: {
    signature: '(getdist [base-point] [prompt])',
    description: 'Prompts the user for a distance and returns a real number.',
  },
  getstring: {
    signature: '(getstring [cr] [prompt])',
    description: 'Prompts the user for a string. Non-nil `cr` allows spaces.',
  },
  getreal: {
    signature: '(getreal [prompt])',
    description: 'Prompts the user for a real number.',
  },
  getint: {
    signature: '(getint [prompt])',
    description: 'Prompts the user for an integer.',
  },
  getkword: {
    signature: '(getkword [prompt])',
    description: 'Prompts the user to pick one of the keywords defined by the last `initget`.',
  },
  princ: {
    signature: '(princ [expression [file-descriptor]])',
    description: 'Prints a value without a trailing newline. `(princ)` prints a blank line.',
  },
  prin1: {
    signature: '(prin1 [expression [file-descriptor]])',
    description: 'Prints a value in a machine-readable form (strings keep their quotes).',
  },
  prompt: {
    signature: '(prompt message)',
    description: 'Writes a message to the command line area.',
  },
  strcat: {
    signature: '(strcat string1 [string2 ...])',
    description: 'Concatenates strings and returns the result.',
  },
  strlen: {
    signature: '(strlen string)',
    description: 'Returns the number of characters in a string.',
  },
  substr: {
    signature: '(substr string start [length])',
    description: 'Returns a substring; `start` is 1-based.',
  },
  rtos: {
    signature: '(rtos number [mode [precision]])',
    description: 'Converts a real number to a string using the current (or given) unit mode.',
  },
  atof: {
    signature: '(atof string)',
    description: 'Converts a string to a real number.',
  },
  itoa: {
    signature: '(itoa integer)',
    description: 'Converts an integer to a string.',
  },
  atoi: {
    signature: '(atoi string)',
    description: 'Converts a string to an integer.',
  },
  list: {
    signature: '(list expressions...)',
    description: 'Builds a list from the evaluated expressions.',
  },
  cons: {
    signature: '(cons item list)',
    description: 'Prepends an item to a list (or builds a dotted pair for two atoms).',
  },
  car: {
    signature: '(car list)',
    description: 'Returns the first element of a list.',
  },
  cdr: {
    signature: '(cdr list)',
    description: 'Returns the list without its first element.',
  },
  nth: {
    signature: '(nth index list)',
    description: 'Returns the element at a zero-based index.',
  },
  length: {
    signature: '(length list)',
    description: 'Returns the number of elements in a list or characters in a string.',
  },
  assoc: {
    signature: '(assoc key association-list)',
    description: 'Finds the first pair whose key matches, e.g. `(assoc 8 entlist)` returns the layer.',
  },
  subst: {
    signature: '(subst new-item old-item list)',
    description: 'Replaces every occurrence of `old-item` with `new-item` in a list.',
  },
  'vl-position': {
    signature: '(vl-position item list)',
    description: 'Returns the zero-based index of an item in a list, or nil.',
  },
  'vlax-ename->vla-object': {
    signature: '(vlax-ename->vla-object entity)',
    description: 'Converts an entity name to a VLA (ActiveX) object. Requires `(vl-load-com)`.',
  },
  'vlax-vla-object->ename': {
    signature: '(vlax-vla-object->ename object)',
    description: 'Converts a VLA object back to an entity name.',
  },
  'vl-load-com': {
    signature: '(vl-load-com)',
    description: 'Loads the ActiveX/COM support. Call once, usually at the top of a file.',
  },
  trans: {
    signature: '(trans point from to [displacement])',
    description: 'Translates a point between coordinate systems (0 = WCS, 1 = UCS, 2 = DCS, 3 = paper space).',
  },
  'getvar': {
    signature: '(getvar "SYSTEMVAR")',
    description: 'Reads an AutoCAD system variable, e.g. `(getvar "DIMSCALE")`.',
  },
  'setvar': {
    signature: '(setvar "SYSTEMVAR" value)',
    description: 'Sets an AutoCAD system variable.',
  },
  type: {
    signature: '(type item)',
    description: 'Returns the data type of an item: `INT`, `REAL`, `STR`, `LIST`, `ENAME`, `SYM`, `SUBR`…',
  },
  numberp: {
    signature: '(numberp item)',
    description: 'Returns T when the item is an integer or a real.',
  },
  listp: {
    signature: '(listp item)',
    description: 'Returns T when the item is a list (including nil).',
  },
  boundp: {
    signature: '(boundp symbol)',
    description: 'Returns T when the symbol has a value.',
  },
  null: {
    signature: '(null item)',
    description: 'Returns T when the item is nil.',
  },
  eq: {
    signature: '(eq item1 item2)',
    description: 'True when both arguments are the same object (or the same number/string value).',
  },
  equal: {
    signature: '(equal item1 item2 [tolerance])',
    description: 'Deep equality for lists and strings, with an optional tolerance for reals.',
  },
  'vl-sort': {
    signature: '(vl-sort list comparison)',
    description: 'Sorts a list with a two-argument predicate, e.g. `(vl-sort pts (function (lambda (a b) (< (car a) (car b)))))`.',
  },
  'vl-remove-if': {
    signature: '(vl-remove-if predicate list)',
    description: 'Returns the list without the elements matching the predicate.',
  },
  'vl-filename-directory': {
    signature: '(vl-filename-directory path)',
    description: 'Returns the directory part of a file name.',
  },
  open: {
    signature: '(open filename mode)',
    description: 'Opens a file: mode is `"r"`, `"w"` or `"a"`. Returns a file descriptor.',
  },
  close: {
    signature: '(close file-descriptor)',
    description: 'Closes a file opened with `open` and returns nil.',
  },
  'read-line': {
    signature: '(read-line [file-descriptor])',
    description: 'Reads a line from a file or from the keyboard.',
  },
  'write-line': {
    signature: '(write-line string [file-descriptor])',
    description: 'Writes a string followed by a newline.',
  },
};

/* ------------------------------------------------------------- providers */

class AutoLispSymbolProvider implements vscode.DocumentSymbolProvider {
  public provideDocumentSymbols(document: vscode.TextDocument): vscode.DocumentSymbol[] {
    const text = document.getText();
    const { functions } = scan(text);
    return functions.map((fn) => {
      const start = document.positionAt(fn.start);
      const end = document.positionAt(Math.min(fn.end, text.length));
      const namePos = document.positionAt(fn.nameStart);
      const nameEnd = document.positionAt(fn.nameStart + fn.name.length);
      const isCommand = fn.name.toLowerCase().startsWith('c:');
      const symbol = new vscode.DocumentSymbol(
        fn.name,
        isCommand ? 'command' : 'function',
        isCommand ? vscode.SymbolKind.Method : vscode.SymbolKind.Function,
        new vscode.Range(start, end),
        new vscode.Range(namePos, nameEnd),
      );
      return symbol;
    });
  }
}

class AutoLispHoverProvider implements vscode.HoverProvider {
  public provideHover(document: vscode.TextDocument, position: vscode.Position): vscode.Hover | undefined {
    const text = document.getText();
    const offset = document.offsetAt(position);
    const word = wordAt(text, offset);
    if (!word) {
      return undefined;
    }
    const key = word.word.toLowerCase();
    const entry = DOCS[key] ?? DOCS[word.word];
    if (!entry) {
      return undefined;
    }
    const markdown = new vscode.MarkdownString();
    markdown.appendCodeblock(entry.signature, 'lisp');
    markdown.appendMarkdown(entry.description);
    return new vscode.Hover(markdown, new vscode.Range(document.positionAt(word.start), document.positionAt(word.end)));
  }
}

class AutoLispFoldingProvider implements vscode.FoldingRangeProvider {
  public provideFoldingRanges(document: vscode.TextDocument): vscode.FoldingRange[] {
    const text = document.getText();
    const { functions } = scan(text);
    return functions.map((fn) => {
      const start = document.positionAt(fn.start).line;
      const end = document.positionAt(Math.min(fn.end, text.length)).line;
      return new vscode.FoldingRange(start, Math.max(start, end - 1), vscode.FoldingRangeKind.Region);
    });
  }
}

function collectDiagnostics(document: vscode.TextDocument): vscode.Diagnostic[] {
  const text = document.getText();
  const { errorOffset, errorMessage } = scan(text);
  if (errorOffset === null || !errorMessage) {
    return [];
  }
  const position = document.positionAt(Math.min(errorOffset, text.length));
  const line = document.lineAt(position.line);
  const range = new vscode.Range(position, new vscode.Position(position.line, Math.max(line.text.length, position.character)));
  const diagnostic = new vscode.Diagnostic(range, errorMessage, vscode.DiagnosticSeverity.Error);
  diagnostic.source = 'AutoLISP';
  return [diagnostic];
}

export function registerAutoLisp(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.languages.registerDocumentSymbolProvider({ language: 'autolisp' }, new AutoLispSymbolProvider(), {
      label: 'AutoLISP functions',
    }),
    vscode.languages.registerHoverProvider({ language: 'autolisp' }, new AutoLispHoverProvider()),
    vscode.languages.registerFoldingRangeProvider({ language: 'autolisp' }, new AutoLispFoldingProvider()),
  );

  const collection = vscode.languages.createDiagnosticCollection('autolisp');
  context.subscriptions.push(collection);

  const timers = new Map<string, ReturnType<typeof setTimeout>>();

  const refresh = (document: vscode.TextDocument): void => {
    if (document.languageId !== 'autolisp') {
      return;
    }
    const enabled = vscode.workspace.getConfiguration('autolisp').get<boolean>('diagnostics.enabled', true);
    if (!enabled) {
      collection.delete(document.uri);
      return;
    }
    collection.set(document.uri, collectDiagnostics(document));
  };

  const schedule = (document: vscode.TextDocument): void => {
    const key = document.uri.toString();
    const existing = timers.get(key);
    if (existing) {
      clearTimeout(existing);
    }
    timers.set(
      key,
      setTimeout(() => {
        timers.delete(key);
        refresh(document);
      }, 300),
    );
  };

  context.subscriptions.push(
    vscode.workspace.onDidOpenTextDocument(refresh),
    vscode.workspace.onDidChangeTextDocument((event) => schedule(event.document)),
    vscode.workspace.onDidCloseTextDocument((document) => {
      collection.delete(document.uri);
      const key = document.uri.toString();
      const timer = timers.get(key);
      if (timer) {
        clearTimeout(timer);
        timers.delete(key);
      }
    }),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('autolisp.diagnostics.enabled')) {
        for (const document of vscode.workspace.textDocuments) {
          refresh(document);
        }
      }
    }),
  );

  for (const document of vscode.workspace.textDocuments) {
    refresh(document);
  }
}
