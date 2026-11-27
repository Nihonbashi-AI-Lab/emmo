# エディターに機能を追加する

本文検索・置換・リンク編集・原稿フォントの4機能は、同梱コマンドとして登録しています。編集・フォーマット・表示メニューのいずれかに機能を足す場合は、置換の実装（`replace.js`）を例にできます。

## 例：原稿の先頭を表示する

1. `feature-commands.js` の `featureCatalog` に次の定義を加えます。IDは既存のメニュー・コマンドと重ならない名前を使います。ショートカットは省略できます。

   ```js
   {id:'scroll-to-start', group:'view', label:'原稿の先頭を表示'}
   ```

2. `scroll-to-start.js` に動作を書き、IDに登録します。

   ```js
   featureCommands.register('scroll-to-start', () => {
     document.getElementById('paper').scrollIntoView({block:'start'});
   });
   ```

3. `index.html` に `<script src="scroll-to-start.js"></script>` を追加します。配置は `feature-commands.js` より後、`editor.js` より前です。アプリを起動し、「表示 → 原稿の先頭を表示」を選びます。

メニューは `group` が `edit`、`format`、`view` の順に「編集」「フォーマット」「表示」へ対応します。ショートカットを付ける場合は `Ctrl+Shift+M` のように書きます。登録情報をWindowsのメニューと本文のキー処理で共用します。公開前にはWindowsの実機でもIME変換中、ダイアログ表示中、プレーンテキスト、閲覧固定での動作を確認します。編集可否や選択範囲は各機能が確認します。

既存のメニューやコマンドとID・ショートカットが重なると、メニューの構築時にエラーになります。フォーマットのコマンドは、プレーンテキストではメニューとキーの両方で無効です。

## ファイル操作や外部サービスを伴う場合

この仕組みが追加するのはアプリと一緒に配布する機能です。原稿やユーザーフォルダーからJavaScriptを読み込む処理はありません。本文を表示・選択する処理はレンダラーで行い、ファイル操作や外部プロセスの起動はメインプロセスが担います。新しい権限が必要な場合は、`preload.js` に用途を限定した操作を定義し、メイン側で送信元・引数・対象を検証します。本文を書き換える機能では、既存の編集経路を使い、取り消しと未保存表示も確認します。

登録の単体テストは `node --test tests/feature-commands.test.js`、実画面の回帰テストは `py -m unittest discover -s tests` で実行できます。

新しい機能を配布するときは、実装ファイルとテストを `scripts/source-files.txt` に加えます。この一覧は配布するソースZIPの中身と一致します。
