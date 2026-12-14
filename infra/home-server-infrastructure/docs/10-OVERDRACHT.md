# 12. Overdracht voor onafhankelijke review (ChatGPT)

Repo `eelbrethouwer-jpg/energiehuis_card`, branch `claude/home-server-infrastructure`, map `infra/home-server-infrastructure/` (opzet zodat het later repo `home-server-infrastructure` kan worden; aanmaken kon ik niet — beslissing Eelco).

Te beoordelen: veiligheid van de scripts (geen destructieve acties; dry-run standaard), juistheid van de architectuurkritiek (RAM-budget), geloofwaardigheid van de AI-toegangsclaims (alleen Claude-docs geverifieerd; Codex = te valideren), autorisatiematrix, rollback.
Bekende beperkingen: PowerShell niet op Windows gedraaid; Proxmox/VMware-commando's niet op Proxmox gedraaid; Codex-docs onbereikbaar; ASUS-specificaties onbekend; branch protection ongecontroleerd.
Onzekerheden in config: `claude-managed-settings.json` deny-patronen (syntaxis verifiëren), `codex-config.toml` sleutels, `tailscale-acl.example.json` (tags/gebruikers aanpassen).
Besluiten nodig: aparte repo; dev-VM RAM (4 vs 6–8 GB); agent-VM uitstellen; ZFS vs LVM-thin.
Review-oordeel (GO/GO MET OPMERKINGEN/NO-GO) is er nog niet; dit is **geen** vrijgave.
