export interface SampleDocumentTemplate {
  id: string;
  title: string;
  fileName: string;
  sourceType: 'sample';
  content: string;
}

export const SAMPLE_DOCUMENTS: SampleDocumentTemplate[] = [
  {
    id: 'sample-raft-consensus',
    title: 'Raft Distributed Consensus Architecture Notes',
    fileName: 'raft-consensus-notes.md',
    sourceType: 'sample',
    content: `# Raft Distributed Consensus Architecture Notes

## 1. Core Design Philosophy
Raft decomposes consensus into three relatively independent subproblems: leader election, log replication, and safety. Unlike Paxos, which treats single-decree consensus as the foundation, Raft enforces strong leadership—all log entries flow strictly from the leader to follower nodes.

## 2. Server States and Term Numbers
At any given time, each server operates in one of three states: Leader, Follower, or Candidate. Time is divided into logical epochs called terms, numbered with consecutive integers. Every term begins with an election. If a candidate wins a majority of votes in the cluster, it serves as leader for the remainder of that term. If a vote splits with no majority, the term ends without a leader and a new term begins promptly after a randomized election timeout (typically 150ms to 300ms).

Servers exchange current term numbers on every RPC. If a server receives a request or response with a higher term number than its own, it immediately updates its current term and reverts to follower state. Conversely, if a server receives a request with a stale term number, it rejects the RPC.

## 3. Leader Election and Split-Vote Prevention
Followers expect periodic AppendEntries heartbeats from the leader. If a follower receives no communication over its election timeout window, it increments its current term, transitions to candidate, votes for itself, and issues RequestVote RPCs in parallel to all other peers.

To prevent split votes from repeating indefinitely, Raft relies on randomized election timeouts chosen uniformly from [150ms, 300ms]. Because each server picks an independent timeout, one server typically times out first, gathers a majority, and sends heartbeats before peers begin their own elections.

## 4. Log Replication and Commit Index Rules
When a client submits a command to the leader, the leader appends the entry to its local write-ahead log with the current term and index, then issues AppendEntries RPCs in parallel to all followers. Once the entry has been safely replicated on a majority of servers, the leader advances its commitIndex, applies the command to its state machine, and returns the execution result to the client.

Every AppendEntries RPC carries prevLogIndex and prevLogTerm for the entry immediately preceding the new entries. If a follower does not find an entry matching both index and term in its own log, it rejects the AppendEntries call. The leader maintains a nextIndex pointer for each follower and decrements it on rejection until the leader and follower logs converge, overwriting any conflicting uncommitted entries on the follower.

## 5. Safety Restrictions and Cluster Membership Changes
To guarantee the Leader Completeness Property, a candidate cannot win an election unless its log contains all committed entries. Voters enforce this during RequestVote by comparing the candidate's lastLogTerm and lastLogIndex against their own log; a voter denies its vote if its own log is more up-to-date.

Single-server membership changes can be performed safely without joint consensus because any two majorities of N and N+1 (or N-1) servers overlap by at least one node. However, adding or removing multiple servers simultaneously requires a two-phase Joint Consensus configuration (C_old,new) to prevent two disjoint majorities from electing two independent leaders in the same term.`
  },
  {
    id: 'sample-zero-trust-policy',
    title: 'Enterprise Zero-Trust & API Key Governance Policy',
    fileName: 'zero-trust-security-policy-2026.md',
    sourceType: 'sample',
    content: `# Enterprise Zero-Trust & API Key Governance Policy (Rev 4.2)

## 1. Scope and Applicability
This policy governs all production services, internal developer platforms, microservices, and AI inference gateways operated by Northstar Cloud Engineering. Compliance is mandatory for all engineering squads, contractors, and automated CI/CD runners.

## 2. Identity Verification and Short-Lived Credentials
Static long-lived bearer tokens are prohibited across production workloads. All service-to-service communication must authenticate via mutual TLS (mTLS) backed by SPIFFE workload identities with a maximum X.509 certificate TTL of 4 hours. Human administrative access requires hardware-backed FIDO2 MFA and just-in-time (JIT) elevation that automatically expires after 60 minutes.

## 3. Secret Storage and Server-Side Boundary Rules
Third-party model provider keys, database credentials, and webhook signing secrets must never be bundled into client-side JavaScript, mobile binaries, or public container layers. Browser applications must route all privileged third-party API calls through an authenticated server-side proxy endpoint.

All secrets are stored in HashiCorp Vault or Cloud KMS and injected into runtime memory via environment variables at container boot. Secrets rotation occurs every 30 days for Tier-1 payment and identity services, and every 90 days for standard internal analytics services.

## 4. Network Segmentation and Egress Controls
Every Kubernetes namespace operates under a default-deny NetworkPolicy. Explicit allowlists are required for both ingress and egress traffic. Production inference gateways may only initiate outbound HTTPS (TCP 443) connections to approved model endpoints and telemetry collectors; arbitrary internet egress from application pods is blocked at the egress gateway.

## 5. Audit Logging and Incident Escalation
Every authorization decision, secret retrieval, and administrative role change must emit an immutable structured audit event to the central SIEM within 5 seconds. Logs are retained in WORM (Write-Once-Read-Many) object storage for 365 days.

Suspected credential exposure triggers an automated P1 incident response: the compromised secret is revoked within 5 minutes, affected workload pods are cycled, and a post-incident root-cause review must be filed within 48 hours of containment.`
  },
  {
    id: 'sample-clinical-assay-sop',
    title: 'SOP-418: Multiplex Plasma Biomarker Assay Protocol',
    fileName: 'sop-418-biomarker-assay.md',
    sourceType: 'sample',
    content: `# SOP-418: Multiplex Plasma Biomarker Assay Protocol

## 1. Purpose and Intended Use
This Standard Operating Procedure defines sample preparation, calibration, plate layout, and quality-control acceptance criteria for quantifying inflammatory cytokines (IL-6, TNF-alpha, and CRP) in human EDTA plasma using the Luminex xMAP 96-well magnetic bead assay.

## 2. Sample Collection and Pre-Analytical Handling
Whole blood must be collected in K2-EDTA lavender-top tubes and inverted gently 8 to 10 times immediately after draw. Centrifuge samples within 30 minutes at 1,500 x g for 15 minutes at 4 degrees Celsius. Transfer the upper plasma layer into polypropylene cryovials without disturbing the buffy coat.

Plasma aliquots must be stored at -80 degrees Celsius within 2 hours of collection. Samples may undergo a maximum of two freeze-thaw cycles; samples exceeding two freeze-thaw cycles must be flagged as invalid due to TNF-alpha degradation risk. Thaw samples on wet ice for 45 minutes and vortex briefly prior to dilution.

## 3. Reagent Preparation and Calibration Curve
Equilibrate the 96-well assay plate, assay diluent, and magnetic bead suspension to room temperature (20 to 25 degrees Celsius) for 30 minutes before starting. Sonicate the multiplexed bead vial for 30 seconds and vortex for 60 seconds to disperse bead aggregates.

Prepare a 7-point serial dilution of the lyophilized master standard in assay diluent (1:4 dilution steps from S1 down to S7), plus a blank control (S0). All standards, blanks, and quality control samples (QC-Low and QC-High) must be run in duplicate wells.

## 4. Incubation, Washing, and Instrument Readout
Dispense 50 microliters of magnetic bead suspension into each well, followed by 50 microliters of standard, QC, or 1:2 diluted plasma sample. Seal the plate with light-blocking foil and incubate on an orbital plate shaker at 800 rpm for 120 minutes at room temperature.

Wash the plate three times with 200 microliters of 1x Wash Buffer using a calibrated magnetic plate washer, allowing 60 seconds of magnetic settling between aspiration cycles. Add 50 microliters of biotinylated detection antibody cocktail and incubate for 60 minutes at 800 rpm. After three additional washes, add 50 microliters of Streptavidin-PE conjugate and incubate for 30 minutes. Resuspend beads in 125 microliters of sheath fluid and acquire at least 50 beads per analyte region on the Luminex 200 analyzer.

## 5. Quality Control Acceptance Criteria
A run is valid only if:
1. Standard curve R-squared is >= 0.990 using a 5-parameter logistic (5PL) fit.
2. Duplicate well Coefficient of Variation (%CV) is <= 15% for all standards and QC samples.
3. Both QC-Low and QC-High recover within +/- 20% of their lot-certified nominal concentrations.
4. Blank well Median Fluorescence Intensity (MFI) remains below 40 MFI units across all three analyte channels.`
  }
];
