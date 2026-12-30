# Eval: 20 real pull requests

Writer: gemini-3.5-flash-lite. Judge: claude-sonnet-5-5, which rules on every statement against the full diff.
PRs are picked by the rule in `eval/select.ts`. Rerun with `node eval/run.ts --fresh`.

**Accuracy 4.11 / 5. Clarity 3.42 / 5.** 19 of 20 PRs graded.

Of 323 statements: supported 278 (86.1%), imprecise 44 (13.6%), unsupported 0 (0.0%), wrong 1 (0.3%).

| PR | Lines | Files | Accuracy | Clarity | Not fully supported | Drafts | Seconds |
|---|---|---|---|---|---|---|---|
| [fastapi/fastapi#14490](fastapi-14490.md) | 420 | 3 | 4 | 3 | 4 imprecise of 15 | 1 | 9 |
| [django/django#22177](django-22177.md) | 89 | 3 | 4 | 4 | 4 imprecise of 17 | 2 | 10 |
| [home-assistant/core#198413](core-198413.md) | 91 | 4 | 5 | 4 | none of 16 | 1 | 9 |
| [rails/rails#60675](rails-60675.md) | 326 | 18 | 4 | 3 | 4 imprecise of 16 | 2 | 21 |
| [laravel/framework#62970](framework-62970.md) | 78 | 2 | 4 | 3 | 3 imprecise of 15 | 2 | 9 |
| [spring-projects/spring-boot#51903](spring-boot-51903.md) | 129 | 6 | 3 | 4 | 6 imprecise of 18 | 1 | 7 |
| [dotnet/aspnetcore#70988](aspnetcore-70988.md) | 135 | 2 | 5 | 3 | none of 14 | 2, 1 cut | 12 |
| [hashicorp/terraform#39578](terraform-39578.md) | 82 | 3 | 5 | 4 | none of 16 | 2, 1 cut | 8 |
| [grafana/grafana#138989](grafana-138989.md) | 433 | 15 | 4 | 3 | 3 imprecise of 21 | 1 | 9 |
| [cli/cli#15108](cli-15108.md) | 444 | 12 | 5 | 4 | none of 19 | 2 | 9 |
| [facebook/react#38283](react-38283.md) | 96 | 3 | 4 | 3 | 2 imprecise of 17 | 2, 1 cut | 7 |
| [vuejs/core#16719](core-16719.md) | 1294 | 6 | 4 | 3 | 1 imprecise of 17 | 2 | 6 |
| [sveltejs/svelte#19743](svelte-19743.md) | 97 | 14 | 4 | 4 | 3 imprecise of 20 | 1 | 8 |
| [astral-sh/ruff#31934](ruff-31934.md) | 45 | 2 | 2 | 3 | 1 wrong, 6 imprecise of 16 | 2 | 21 |
| [tokio-rs/tokio#8840](tokio-8840.md) | 32 | 9 | 4 | 3 | 4 imprecise of 15 | 2 | 11 |
| [redis/redis#16520](redis-16520.md) | 100 | 3 | 5 | 4 | none of 17 | 2 | 22 |
| [ktorio/ktor#6025](ktor-6025.md) | 560 | 21 | 4 | 4 | 1 imprecise of 22 | 2 | 20 |
| [elixir-lang/elixir#16294](elixir-16294.md) | 106 | 3 | 3 | 3 | 3 imprecise of 15 | 1 | 10 |
| [denoland/deno#37096](deno-37096.md) | 11428 | 102 | 5 | 3 | none of 17 | 1 | 5 |
