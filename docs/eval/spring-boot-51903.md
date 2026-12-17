# spring-projects/spring-boot#51903: Support configuring the embedded LDAP listen address

**Summary:** Adds `spring.ldap.embedded.address` so the embedded LDAP server can bind to a single address, for both LDAP and LDAPS listeners. The auto-configured client URL now uses that address, and stays on `localhost` when the address is unset or a wildcard.

## 1. intro: Embedded LDAP gets a listen address / Bind to one address, not every interface

- Embedded LDAP servers can now bind to one address, using the new `spring.ldap.embedded.address` property. _[pr, h10]_
- When it is unset, the server still listens on every interface. _[pr, h1]_

## 2. overview: One property, two uses / Server binding and client URL

- `EmbeddedLdapProperties` holds the address, `EmbeddedLdapAutoConfiguration` binds it, and `EmbeddedLdapConnectionDetails` puts it in the client URL. _[h10, h4, h7]_

## 3. code: Both listeners use the address / LDAPS and plain LDAP

On screen: h4, rows 4-4, 10-15

- `createListenerConfig` reads the configured address. _[h4]_
- It passes it to both the LDAPS listener and the plain LDAP listener. _[h4]_

## 4. code: The client URL follows the server / Unset and wildcard stay on localhost

On screen: h7, rows 3-6, 10-13, 14-15

- `getUrls` now calls `getHost` instead of hardcoding `localhost`. _[h7]_
- An unset or wildcard address still gives `localhost`. _[h7]_
- Any other address goes into the URL, with brackets around IPv6. _[h7]_

## 5. risks: Description and code disagree / Confirm which behavior is intended

- The description and the code disagree. _[pr, h7]_
- The description keeps `localhost` for loopback addresses, but the code writes `127.0.0.1` into the URL. _[pr, h7, h17]_
  - (shown) Loopback: the description says `localhost`, but the code and tests use the configured address. _[pr, h7, h17]_
  - (shown) IPv6 zones: the description says `%` becomes `%25`, but a test expects it unencoded. _[pr, h17]_
  - (shown) `ldapsListenerUsesConfiguredAddress` checks the listener, but not the client URL or a connection. _[h14]_

## 6. test: Try it on loopback / Then try unset and IPv6

- To try it, set the address to `127.0.0.1` and check that the client URL matches. _[h14]_
  - (shown) Set `spring.ldap.embedded.address` to `127.0.0.1`; check the listen address and client URL. _[h14]_
  - (shown) Leave the address unset; check that `getListenAddress` returns null. _[h14]_
  - (shown) Set the address to `::1`; check that the client URL has brackets. _[h17]_

---

# Judge

Accuracy **5**: Every statement checks out against the hunks, including the flagged mismatches between the description and the code on loopback and on the IPv6 zone.

Clarity **4**: The script covers what changed, how it works, where to look, and the risks. It is slightly thin on why: it does not mention that a non-loopback bind would otherwise leave the client pointing at localhost. The class names also come fast when heard once.

Left out: Nothing important. The script could add that the docs hunk (h2) says only that all-interfaces binding gives localhost, which is another place the description and code diverge on loopback.

