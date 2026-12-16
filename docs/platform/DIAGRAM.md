# Architectuurdiagram

```mermaid
flowchart TB
  subgraph ASUS["ASUS-server (Windows-host + VMware)"]
    subgraph HA["VM: Home Assistant (ongewijzigd, eigen VM)"]
      HAcore["HA core + recorder"]
      HAapp["Energy Agent-app (huidige route, terugval)"]
    end
    subgraph PLAT["VM: Agent Platform (Ubuntu Server LTS)"]
      CC["Control Center (PWA, NL)"]
      API["Platform-API (gedocumenteerd, versioned)"]
      RT["Agent Runtime: supervisor + scheduler"]
      AG["Agents: Product · Energy · Pitmaster · Quality-regie · Innovation …"]
      MEM[("Platformdata: SQLite + agentgeheugen")]
      AIG["AI Gateway (standaard: geen AI)"]
      SEC[("Secretstore (alleen leesbaar voor de runtime)")]
      TS["Tailscale"]
    end
    subgraph LAB["VM: TestLab (geen route naar productie)"]
      WK["Worker: wegwerpcontainers, geen netwerk"]
    end
  end
  GH["GitHub (publiek, GET)"]
  PH["iPhone / tablet / desktop"]
  HH["HomeHub (on hold)"]
  PH -- "Tailscale" --> TS --> CC --> API --> RT
  RT --> AG --> MEM
  AG -- "Connector: HA (lezen)" --> HAcore
  AG -- "Connector: GET" --> GH
  AG -- "taak: testrun (geen secrets)" --> WK
  AG --> AIG
  RT --> SEC
  API -. "later, apart akkoord" .- HH
```

Netwerkregels: Platform → HA alleen lezen op de API-poort; Platform → TestLab alleen het taakkanaal (één richting, geen secrets); TestLab → alles anders: geblokkeerd; HA-VM → Platform: niets; Tailscale alleen op de Platform-VM.
