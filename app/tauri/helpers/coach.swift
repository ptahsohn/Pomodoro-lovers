// Pomodoro Lovers coach: a small helper the app runs to use the language
// model built into macOS (Apple Intelligence). Nothing leaves the Mac.
//
//   coach status            -> {"ok":true} or {"ok":false,"error":...}
//   coach steps   < task    -> {"ok":true,"steps":["...", ...]}
//   coach reflect < summary -> {"ok":true,"text":"..."}

import Foundation
import FoundationModels

@Generable
struct Plan {
    @Guide(description: "Three to six concrete steps, each doable in one 25-minute pomodoro, each under 12 words, starting with a verb.")
    var steps: [String]
}

func reply(_ object: [String: Any]) -> Never {
    let data = try! JSONSerialization.data(withJSONObject: object)
    FileHandle.standardOutput.write(data)
    exit(0)
}

func fail(_ message: String) -> Never { reply(["ok": false, "error": message]) }

let mode = CommandLine.arguments.dropFirst().first ?? "status"
let input = String(data: FileHandle.standardInput.readDataToEndOfFile(), encoding: .utf8)?
    .trimmingCharacters(in: .whitespacesAndNewlines) ?? ""

switch SystemLanguageModel.default.availability {
case .available:
    break
case .unavailable(let reason):
    switch reason {
    case .appleIntelligenceNotEnabled:
        fail("Turn on Apple Intelligence in System Settings to use the coach.")
    case .modelNotReady:
        fail("The on-device model is still downloading. Try again later.")
    case .deviceNotEligible:
        fail("This Mac can't run the on-device model.")
    @unknown default:
        fail("The on-device model isn't available.")
    }
}

if mode == "status" { reply(["ok": true]) }
if input.isEmpty { fail("Nothing to work with.") }

let task = Task {
    do {
        switch mode {
        case "steps":
            let session = LanguageModelSession(instructions: """
                You help someone plan focused work in 25-minute pomodoros. \
                Split the task they give you into small, concrete next steps. \
                Use the same language as the task.
                """)
            let response = try await session.respond(
                to: "Task: \(input)", generating: Plan.self)
            let steps = response.content.steps
                .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
                .filter { !$0.isEmpty }
            reply(["ok": true, "steps": Array(steps.prefix(6))])
        case "reflect":
            let session = LanguageModelSession(instructions: """
                You are a warm, concise focus coach. From a person's week of \
                pomodoro statistics, write a short reflection in second person: \
                one sentence on what went well, one on a pattern you notice, \
                and one small suggestion for next week. At most 70 words. \
                Use only the numbers given; don't invent any.
                """)
            // The on-device guardrails now and then flag harmless numbers;
            // a fresh try with the same facts usually goes through.
            var lastError: Error?
            for prompt in [input, "Here are my focus statistics for this week. \(input)"] {
                do {
                    let fresh = lastError == nil ? session : LanguageModelSession(instructions: """
                        You are a warm, concise focus coach. Write three short \
                        sentences about this person's week of focus statistics: \
                        a strength, a pattern, and a small suggestion. Use only \
                        the numbers given.
                        """)
                    let response = try await fresh.respond(to: prompt)
                    reply(["ok": true, "text": response.content])
                } catch {
                    lastError = error
                }
            }
            throw lastError!
        default:
            fail("Unknown mode \(mode)")
        }
    } catch {
        fail("The coach couldn't answer: \(error.localizedDescription)")
    }
}
_ = task
RunLoop.main.run()
