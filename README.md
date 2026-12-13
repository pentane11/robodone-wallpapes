# LED Dot Studio for Windows

季節のGIF、12時間制の時計、カウントダウン、文字、LEDドット作品を、接続した拡張ディスプレイへ表示するWindowsアプリです。

## 起動

1. [Windows版のリリース](https://github.com/pentane11/robodone-wallpapes/releases/latest) から **LED-Dot-Studio-Windows-x64.zip** をダウンロードします。
2. ZIPを右クリックして「すべて展開」を選び、展開したフォルダ内の **LEDDotStudio.exe** を開きます。
3. 外部画面に出すときは、Windowsの **Win + P** で「拡張」を選び、アプリの「HDMI出力」で画面を選んで「全画面出力を開始」を押します。編集画面は手元に残ります。Escで出力を終了できます。

## 操作

- 時計はAM／PM付きの12時間表示です。プレビューの時計と日付を別々にドラッグできます。時計・日付・背景の配置と、選んだ背景は再起動後も復元します。
- 「1〜12月…」に季節GIFが入っています。背景GIFとカウントダウンを別々に操作できます。ドットの形は四角と丸、GIFのドット数は16:9で21段階です。
- 「終了音」は初期状態でオフです。オンにすると、タイマーが00:00に達したときだけ1回鳴ります。音はWindowsの標準出力から再生します。
- 「外観…」で時計とタイマーを調整できます。「日付の外観…」では日付のフォント、文字色、サイズ、縁取りを個別に調整でき、設定は自動で保存されます。
- 描画はクリックやドラッグで行います。Pでペン、Eで消しゴム、Ctrl+Zで取り消し、Ctrl+Shift+Zでやり直し、Ctrl+Sで保存します。作品ファイルはMac版と同じ `.ledgrid` 形式です。

## ビルド

Node.js 24以上を使います。`npm ci` で準備し、`npm start` で編集画面を起動できます。`npm test` は作品形式・ドット数・時計・タイマーのチェック、`npm run build:windows` はWindows x64向けのビルドです。GitHub Actionsの Windows build では、生成された `LEDDotStudio.exe` をWindows上で起動して初期チェックを行います。
