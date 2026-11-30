# 能力麻雀（仮）

キャラ固有の能力を使って戦う、オンライン4人リーチ麻雀。

- 設計書：[docs/DESIGN.md](docs/DESIGN.md)
- 開発ルール：[CLAUDE.md](CLAUDE.md)
- Claude Code への指示：[docs/prompts/](docs/prompts/)

## 起動

```
npm install
npm start      # http://localhost:3000
npm test
```

## デプロイ

GitHub の main に push すると Railway が自動デプロイする（`npm start` を実行、`PORT` は Railway が渡す）。
