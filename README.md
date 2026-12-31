# 매트릭스 조합 계산기

명조(Wuthering Waves) 종말 매트릭스에서, 가진 캐릭터로 몇 팀이 나오는지와 누구를 뽑으면 팀이 늘어나는지 계산하는 웹 도구.

https://wuwa-matrix-planner.lostark-sheet.workers.dev

## 실행

빌드 없는 정적 페이지.

```
python -m http.server 5176
```

## 시험

```
node test-solver.mjs
node test-parse.mjs
node test-bundles.mjs
node test-alts.mjs
```

## 권리

비공식 팬 도구. 게임 이미지와 이름의 권리는 Kuro Games에 있으며 MIT 라이선스는 코드에만 적용.
