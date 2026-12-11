import * as vscode from 'vscode';
import { DxfEditorProvider, VIEW_TYPE } from './preview/DxfEditorProvider';
import { registerAutoLisp } from './language/autolisp';

export function activate(context: vscode.ExtensionContext): void {
  const provider = new DxfEditorProvider(context);

  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(VIEW_TYPE, provider, {
      webviewOptions: { retainContextWhenHidden: true },
      supportsMultipleEditorsPerDocument: false,
    }),
  );

  const resolveTarget = (uri?: vscode.Uri): vscode.Uri | undefined =>
    uri && uri instanceof vscode.Uri ? uri : vscode.window.activeTextEditor?.document.uri;

  context.subscriptions.push(
    vscode.commands.registerCommand('cad.preview.open', async (uri?: vscode.Uri) => {
      const target = resolveTarget(uri);
      if (!target) {
        void vscode.window.showWarningMessage('No DXF file is currently open.');
        return;
      }
      await vscode.commands.executeCommand('vscode.openWith', target, VIEW_TYPE);
    }),

    vscode.commands.registerCommand('cad.preview.openToSide', async (uri?: vscode.Uri) => {
      const target = resolveTarget(uri);
      if (!target) {
        void vscode.window.showWarningMessage('No DXF file is currently open.');
        return;
      }
      await vscode.commands.executeCommand(
        'vscode.openWith',
        target,
        VIEW_TYPE,
        vscode.ViewColumn.Beside,
      );
    }),
  );

  registerAutoLisp(context);
}

export function deactivate(): void {
  // nothing to clean up
}
