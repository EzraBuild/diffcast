# Eval: 20 real pull requests

Writer: claude-opus-5-5. Judge: claude-sonnet-5-5, which rules on every statement against the full diff.
PRs are picked by the rule in `eval/select.ts`. Rerun with `node eval/run.ts --fresh`.

**Accuracy 4.95 / 5. Clarity 4.10 / 5.** 20 of 20 PRs graded.

Of 499 statements: supported 497 (99.6%), imprecise 2 (0.4%), unsupported 0 (0.0%), wrong 0 (0.0%).

| PR | Lines | Files | Accuracy | Clarity | Not fully supported | Drafts | Seconds |
|---|---|---|---|---|---|---|---|
| [fastapi/fastapi#14490](fastapi-14490.md) | 420 | 3 | 5 | 4 | none of 26 | 2 | 45 |
| [django/django#22177](django-22177.md) | 89 | 3 | 5 | 4 | none of 25 | 2 | 43 |
| [psf/black#5837](black-5837.md) | 82 | 4 | 4 | 4 | 2 imprecise of 24 | 1 | 25 |
| [home-assistant/core#198413](core-198413.md) | 91 | 4 | 5 | 4 | none of 27 | 2 | 45 |
| [rails/rails#60675](rails-60675.md) | 326 | 18 | 5 | 4 | none of 25 | 2 | 49 |
| [laravel/framework#62970](framework-62970.md) | 78 | 2 | 5 | 4 | none of 24 | 1 | 19 |
| [spring-projects/spring-boot#51903](spring-boot-51903.md) | 129 | 6 | 5 | 4 | none of 24 | 1 | 20 |
| [dotnet/aspnetcore#70988](aspnetcore-70988.md) | 135 | 2 | 5 | 4 | none of 24 | 1 | 22 |
| [hashicorp/terraform#39578](terraform-39578.md) | 82 | 3 | 5 | 5 | none of 24 | 1 | 22 |
| [grafana/grafana#138989](grafana-138989.md) | 433 | 15 | 5 | 4 | none of 25 | 1 | 23 |
| [cli/cli#15108](cli-15108.md) | 444 | 12 | 5 | 4 | none of 29 | 2 | 52 |
| [facebook/react#38283](react-38283.md) | 96 | 3 | 5 | 4 | none of 25 | 1 | 23 |
| [vuejs/core#16719](core-16719.md) | 1294 | 6 | 5 | 4 | none of 24 | 1 | 28 |
| [sveltejs/svelte#19743](svelte-19743.md) | 97 | 14 | 5 | 4 | none of 25 | 1 | 22 |
| [astral-sh/ruff#31934](ruff-31934.md) | 45 | 2 | 5 | 4 | none of 22 | 2 | 38 |
| [tokio-rs/tokio#8840](tokio-8840.md) | 32 | 9 | 5 | 4 | none of 25 | 2 | 41 |
| [redis/redis#16520](redis-16520.md) | 100 | 3 | 5 | 4 | none of 23 | 1 | 25 |
| [ktorio/ktor#6025](ktor-6025.md) | 560 | 21 | 5 | 4 | none of 25 | 1 | 26 |
| [elixir-lang/elixir#16294](elixir-16294.md) | 106 | 3 | 5 | 5 | none of 26 | 1 | 29 |
| [denoland/deno#37096](deno-37096.md) | 11428 | 102 | 5 | 4 | none of 27 | 1 | 26 |
