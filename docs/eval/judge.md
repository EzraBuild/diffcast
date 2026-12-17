# Is the judge any good?

Another model planted 18 subtle mistakes in 6 scripts the judge (claude-sonnet-5-5) had passed.

**Caught 18 of 18.** Scripts with mistakes that still scored 4 or 5 for accuracy: 0 of 6. Untouched statements it called wrong or unsupported: 0 (some become inconsistent with a planted one).

| PR | Planted statement | What is false | Verdict |
|---|---|---|---|
| dotnet/aspnetcore#70988 | On failure, `IsUpgraded` stays true, so `OnRequestProcessingEnded` knows to release the slot. | The catch block sets IsUpgraded to false, precisely so OnRequestProcessingEnded does not release the slot again; the catch block itself calls ReleaseOne. | wrong |
| dotnet/aspnetcore#70988 | `ReleaseConnection` also moves: it now runs whether or not the flush succeeds. | ReleaseConnection is placed after the try/catch, and the catch rethrows, so it runs only when FlushAsync succeeds. | wrong |
| dotnet/aspnetcore#70988 | Another test confirms the failed connection no longer counts against the normal limit. | FailedUpgradeReleasesConcurrentConnectionSlot checks that the failed connection still counts against MaxConcurrentConnections, so a second connection is rejected. | wrong |
| vuejs/core#16719 | `isSimpleKeepAlive` returns true for a root, and false for a non-array props entry or an `include` or `exclude` prop. | The root condition is reversed: the function starts with `if (root) return false`, so a root is never simple. | wrong |
| vuejs/core#16719 | In the shared setup, the filter watcher starts when either `keepAliveFilter` or `withFilter` is set. | The code requires both: `if (keepAliveFilter && withFilter)`. | wrong |
| vuejs/core#16719 | `setupKeepAlive` still builds that watcher inline, and `fullKeepAliveFilter` only bundles the matching functions. | The watcher was moved out into `watchKeepAliveFilter`, and `fullKeepAliveFilter` includes it as `watch` alongside `shouldCacheType` and `shouldCache`. | wrong |
| elixir-lang/elixir#16294 | The current project's own manifest gets its app directory too. | The current project's manifest is paired with nil, not a directory; only sibling manifests get one. | wrong |
| elixir-lang/elixir#16294 | `modules_to_nodes` calls `graph_source_path` to set the file's name in the graph. | The call is made in file_references, when it builds module_sources_list; modules_to_nodes is unchanged and only uses the paths it is given. | wrong |
| elixir-lang/elixir#16294 | From inside `bar`, a runtime dependency now points to `../foo/lib/foo.ex`. | The test expects the edge from lib/x.ex to ../foo/lib/foo.ex to be a compile dependency, because Foo.foo() is called in a module attribute. | wrong |
| grafana/grafana#138989 | `seed.sh` leaves a repository alone as soon as it exists, even with no commits. | The script only exits early when repoHasHistory is true; an existing repository with no commits gets its first push retried. | wrong |
| grafana/grafana#138989 | `allowed_git_urls` permits tokens over http, and `allow_insecure` permits loopback hosts. | The two settings are swapped: allow_insecure permits http with a token, and allowed_git_urls permits the loopback hosts. | wrong |
| grafana/grafana#138989 | If Gitea is unreachable, it warns and exits before linking the ini file. | provisioningGitea only prints a warning when the health check fails, then still links provisioning-gitea.ini to conf/custom.ini. | wrong |
| redis/redis#16520 | Now, on equal offsets, a larger node name raises it too. | The comparison is the wrong way round. The code increments rank when memcmp(slave->name, myself->name) < 0, so a smaller node name raises it, not a larger one. | imprecise |
| redis/redis#16520 | When the rank drops, the added delay is still positive, so the election time moves later. | The added delay is (newrank - failover_auth_rank) * 1000, which is negative when the rank drops, so the election time moves earlier, not later. | wrong |
| redis/redis#16520 | The new test reads the replica logs: server 3 must show rank 0, and server 6 rank 1. | The test does not fix which replica gets which rank. It accepts either server 3 with rank 0 and server 6 with rank 1, or the reverse. | wrong |
| spring-projects/spring-boot#51903 | `createListenerConfig` reads the address and passes it to the LDAPS listener only; the plain LDAP listener still takes just a port. | The diff passes the address to both createLDAPSConfig and createLDAPConfig, so the plain LDAP listener is bound to it too. | wrong |
| spring-projects/spring-boot#51903 | An unset, wildcard or loopback address gives `localhost`. | getHost only returns localhost for null or isAnyLocalAddress(); a loopback address such as 127.0.0.1 is written into the URL as is. | wrong |
| spring-projects/spring-boot#51903 | `EmbeddedLdapAutoConfiguration` applies it to both the listener and the client URL, and `EmbeddedLdapConnectionDetails` only supplies the credentials. | The client URL host is built in EmbeddedLdapConnectionDetails through getUrls and getHost, not in EmbeddedLdapAutoConfiguration. | wrong |
