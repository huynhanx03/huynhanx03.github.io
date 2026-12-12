---
title: "Interpreter and the Boundaries of a Rule Language"
category: "Go"
tags: ["golang", "design-patterns", "interpreter", "rule-language", "validation"]
description: "Follow a rule from grammar to result, separate syntax errors from semantic errors, and bound the cost of evaluation."
updated: 2026-11-27
translationKey: "go/interpreter-and-rule-language-boundaries"
---

A service that receives many events may need filters configured by an operator: keep only warnings from the APAC region, for example. If every filter gets its own `if` branch, each change requires editing and redeploying code. Allowing users to enter more flexible expressions seems easier, but evaluating any input string with `eval` introduces a much larger language than we need and an execution boundary that is difficult to control.

Instead, we can define a small rule language that expresses only the conditions the product needs. This article follows one expression through its grammar, parsing, semantic validation, and comparison with an event. Syntax and resource limits are part of the language’s design, not a patch added after the parser is already running.

You should know [functions](/en/notes/go/functions/), [interfaces](/en/notes/go/interfaces/), and [error handling](/en/notes/go/errors/). In the example, types hold data; compile and evaluation steps live in package or service functions.

## Start with what the operator needs to express

Suppose the system receives events with a severity and a region. The operator wants warning events from APAC, so they write:

~~~text
severity == warn && region == apac
~~~

The `&&` operator means that both conditions must be true. This language does not yet allow parentheses, `OR`, function calls, nested field access, or loops. Keeping the syntax narrow makes it clear what an expression can do, and lets the service validate each field and value instead of executing arbitrary code.

Before parsing, we need an exact description of valid strings. A **grammar** is a set of rules that says which tokens can be combined into an expression. For this language, a simplified grammar is:

~~~text
Rule       = Comparison { "&&" Comparison }
Comparison = Identifier "==" Identifier
Identifier = lowercase-letter { lowercase-letter | digit | "_" }
~~~

A `Rule` has at least one `Comparison`, followed by zero or more comparisons joined by `&&`. Each comparison has a field name, an equality operator, and a literal. Braces in the grammar notation mean that the enclosed part can repeat; they are not characters that users type. The example has two comparisons, so it follows the repetition rule. An expression missing a literal or ending immediately after `&&` does not.

*Head First Design Patterns* uses the Duck Simulator language as another example. A program can contain `right`, `quack`, and `fly` commands, join expressions with semicolons, or repeat an expression with `while`. One part of the grammar in the book is:

~~~text
expression ::= command | sequence | repetition
sequence   ::= expression ";" expression
command    ::= right | quack | fly
repetition ::= while "(" variable ")" expression
variable   ::= [A-Z,a-z]+
~~~

The example `right; while(daylight) fly; quack` combines a command, a repetition, and a final command. The grammar says which structures may be combined; it does not describe every detail of the parser or the meaning of each command.

On the next page, the book maps rules to types such as `Expression`, `Sequence`, `Repetition`, `Variable`, `RightCommand`, `QuackCommand`, and `FlyCommand`. Each expression has `interpret(context)`; the context holds the input stream that interpretation reads and evaluates. Adding a rule can mean adding its expression type; the same structure can also support other behaviors such as pretty-printing a program or validation. The book notes that Interpreter assumes some familiarity with formal grammars; the grammar above supplies the concepts needed to follow the example. The pattern fits small grammars where simplicity matters more than efficiency; the book names scripting and programming languages as use cases. As the number of rules grows, the class structure becomes cumbersome, and a parser or compiler generator may be a better fit. The event-filter grammar in this article is a separate Go adaptation, not the book’s Duck grammar.

## Parse syntax first, then validate meaning

These are separate questions. The parser asks, “Are the tokens in the right positions and shapes?” The validator asks, “Does the application support this field and value?”

For example, `severity warn` is a syntax error because it is missing the `==` operator. By contrast, `tenant == north` has the right grammar shape but is semantically invalid for this language: `tenant` is not an allowed field. Likewise, `severity == urgent` uses a supported field, but `urgent` is not in the set of supported values. Keeping the errors distinct helps the API identify which layer needs correction; it also prevents the validator from guessing what a malformed string was supposed to mean.

In Go, we can parse this flat grammar by splitting the input into whitespace-separated tokens and reading groups of three. That tokenization is part of the contract: `severity==warn` is not accepted; the user must include whitespace as in the example. Check the length limit before allocating parse structures based on the input.

~~~go
package rules

import (
	"errors"
	"fmt"
	"strings"
)

const (
	maxRuleBytes   = 256
	maxRuleClauses = 8
)

var (
	// ErrRuleTooLong reports input that exceeds the byte limit.
	ErrRuleTooLong = errors.New("rule is too long")
	// ErrTooManyClauses reports a rule that exceeds the clause limit.
	ErrTooManyClauses = errors.New("rule has too many clauses")
	// ErrRuleSyntax reports tokens that do not follow the rule grammar.
	ErrRuleSyntax = errors.New("invalid rule syntax")
	// ErrUnknownField reports a field that the rule language does not expose.
	ErrUnknownField = errors.New("unknown rule field")
	// ErrUnsupportedValue reports a value outside a field's allowed set.
	ErrUnsupportedValue = errors.New("unsupported rule value")
	// ErrRuleNotCompiled reports an attempt to evaluate an empty Rule.
	ErrRuleNotCompiled = errors.New("rule is not compiled")
)

type clause struct {
	field string
	value string
}

// Rule is a validated expression. Its clauses stay private after compilation.
type Rule struct {
	clauses []clause
}

// Event contains the fields exposed to the filter language.
type Event struct {
	Severity string
	Region   string
}

// CompileRule parses and validates one bounded rule expression.
func CompileRule(input string) (Rule, error) {
	if len(input) > maxRuleBytes {
		return Rule{}, ErrRuleTooLong
	}

	tokens := strings.Fields(input)
	if len(tokens) == 0 {
		return Rule{}, ErrRuleSyntax
	}

	clauses := make([]clause, 0, maxRuleClauses)
	for i := 0; i < len(tokens); {
		if len(clauses) == maxRuleClauses {
			return Rule{}, ErrTooManyClauses
		}
		if i+2 >= len(tokens) ||
			!isIdentifier(tokens[i]) ||
			tokens[i+1] != "==" ||
			!isIdentifier(tokens[i+2]) {
			return Rule{}, fmt.Errorf("%w near token %d", ErrRuleSyntax, i)
		}

		clauses = append(clauses, clause{
			field: tokens[i],
			value: tokens[i+2],
		})
		i += 3
		if i == len(tokens) {
			break
		}
		if tokens[i] != "&&" {
			return Rule{}, fmt.Errorf("%w near token %d", ErrRuleSyntax, i)
		}
		i++
		if i == len(tokens) {
			return Rule{}, fmt.Errorf("%w at end of input", ErrRuleSyntax)
		}
	}

	if err := validateClauses(clauses); err != nil {
		return Rule{}, err
	}
	return Rule{clauses: clauses}, nil
}

func isIdentifier(token string) bool {
	if token == "" || token[0] < 'a' || token[0] > 'z' {
		return false
	}
	for i := 1; i < len(token); i++ {
		c := token[i]
		if (c < 'a' || c > 'z') && (c < '0' || c > '9') && c != '_' {
			return false
		}
	}
	return true
}

func validateClauses(clauses []clause) error {
	for _, part := range clauses {
		switch part.field {
		case "severity":
			switch part.value {
			case "info", "warn", "error":
			default:
				return fmt.Errorf("%w %q for field %q", ErrUnsupportedValue, part.value, part.field)
			}
		case "region":
			switch part.value {
			case "apac", "emea", "amer":
			default:
				return fmt.Errorf("%w %q for field %q", ErrUnsupportedValue, part.value, part.field)
			}
		default:
			return fmt.Errorf("%w %q", ErrUnknownField, part.field)
		}
	}
	return nil
}

// Matches evaluates a compiled rule against one event.
func Matches(rule Rule, event Event) (bool, error) {
	if len(rule.clauses) == 0 {
		return false, ErrRuleNotCompiled
	}

	for _, part := range rule.clauses {
		var actual string
		switch part.field {
		case "severity":
			actual = event.Severity
		case "region":
			actual = event.Region
		}
		if actual != part.value {
			return false, nil
		}
	}
	return true, nil
}
~~~

`strings.Fields` splits the input into whitespace-separated tokens. The parser then accepts only a three-token comparison and `&&` between groups. Both the syntax and the field/value set are closed. Callers cannot edit the clause list after compilation; a zero-value `Rule` is not treated as a rule that matches everything. `Event` is data only. Parsing, allowlist validation, and match decisions live in package functions.

In a service flow, we would usually compile a rule when its configuration is created or updated, then keep the validated `Rule` to filter many events. That avoids parsing the same string for every event. `CompileRule` checks only syntax and the allowed field/value domain; `Event` data still needs validation at the event-ingress boundary under its own contract. A valid rule does not prove that an event payload is valid.

The parser runs linearly over the tokens, but it rejects inputs over 256 bytes before tokenization and allows at most eight clauses. In Go, `len` on a string counts bytes, not Unicode characters; the byte limit is intentional here because the grammar accepts only ASCII identifiers. It also bounds how much input tokenization must read. This flat language has no parentheses or recursion, so it cannot create a deeply nested tree. If nested groups are added later, check a depth limit during parsing before recursing; a byte limit alone is not a substitute for a depth limit. These are limits for this example, not universal limits for every rule engine.

## Trace one compile and one evaluation

For the input `severity == warn && region == apac`, CompileRule reads:

| Position | Token | Meaning |
| --- | --- | --- |
| 0–2 | `severity`, `==`, `warn` | One comparison: severity equals warn |
| 3 | `&&` | The next comparison must also pass |
| 4–6 | `region`, `==`, `apac` | A second comparison: region equals apac |

After parsing, the validator confirms that `severity` and `region` are in the allowlist, and that `warn` and `apac` are supported values. Only when both steps succeed does it return a `Rule` that can be evaluated. `severity == warn &&` does not compile because the connector has no comparison after it. `tenant == north` does not compile even though its first three tokens have the right shape: that field is unsupported.

For an event `{Severity: "warn", Region: "apac"}`, Matches compares the first clause and then the second; both are true, so it returns `true, nil`. If only Severity changes to `info`, the first clause is false and the function immediately returns `false, nil`. False is a normal filtering result, not an error. If the Rule is a zero value with no compiled clauses, the function returns ErrRuleNotCompiled rather than accidentally interpreting it as “accept every event.”

The language defines AND from left to right and stops as soon as a condition fails. Since the evaluator has no function calls, I/O lookups, state changes, or OR operator, we can account for every possible operation: at most eight string comparisons per event. If the allowlist changes, that is a contract change to review, not a new field that the input string can request on its own.

## A valid rule still needs an execution budget

The 256-byte and eight-clause limits keep one expression from growing without bound. They do not limit how many events the service receives in a batch. A small rule can still create a large total workload if a worker evaluates it against millions of events, or if each match performs an expensive operation. This example has no such expensive operations, but a real system still needs limits on batch size and concurrency, deadlines or cancellation at an appropriate processing boundary, and rate limits on incoming work.

This language does not run Go statements, call functions, or access a filesystem, database, or network. A rule input can only select from a predefined set of fields and values. That is why the input is not passed to a general-purpose code-execution mechanism. If the product needs regular expressions, arithmetic, parentheses, or a larger DSL, evaluate the grammar, parser, computational cost, and limits before expanding it; adding a token also changes what users can ask the system to do.

### Check your understanding

A valid rule has eight comparisons and is applied to two million events. What do this article’s limits tell you, and what is still unbounded?

**Answer:** The rule is within the per-compilation clause limit, and the evaluator performs at most eight comparisons for each event. But that limit does not stop two million calls to Matches: the total could still reach 16 million comparisons. A worker or batch-ingress layer must limit the event count, concurrency, or total processing budget; a syntax limit does not automatically bound the amount of data being evaluated.

## When is this approach useful?

Interpreter provides a way to represent and evaluate a small language the application needs; the grammar can grow according to product requirements. In exchange, the application owns the parser, validator, error rules, grammar compatibility, and resource limits. If a few fixed rules are enough, explicit policy functions may be easier to read than a DSL. If the grammar has grown large, do not keep adding branches to a hand-written parser just because it already exists.

A rule language is a small declarative interface; it is not a way to move business rules out of the service and make every input string valid. The service still decides which caller may store or use a rule, which events are evaluated, and what budget each run receives. A syntactically valid expression only means that it follows the grammar. It does not prove that its sender is allowed to use it, that the event has been validated, or that the whole batch will finish within the desired time.

## Sources and next article

- *Head First Design Patterns*, 2nd Edition, Appendix “Leftover Patterns,” Interpreter, PDF pp.644–645.
- [Go language specification](https://go.dev/ref/spec) — Go syntax, EBNF, and the fact that `len` on a string counts bytes; the grammar in this article belongs to the example language, not Go. As of 27 Nov 2026, the specification identifies Go 1.27 as its language version.
- [`strings.Fields`](https://pkg.go.dev/strings#Fields) — the Go 1.27.4 documentation confirms that the function splits around runs of whitespace characters.
- [Go release history](https://go.dev/doc/devel/release) — Go 1.27.4, released on 10 Nov 2026, was the current stable release when checked on 27 Nov 2026.
- [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments) and [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html) — Go code review and presentation guidance.
- Next: [Mediator and component coordination](/en/notes/go/mediator-and-component-coordination/).
