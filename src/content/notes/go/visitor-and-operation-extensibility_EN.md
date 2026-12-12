---
title: "Visitor and Adding Operations to a Structure"
category: "Go"
tags: ["golang", "design-patterns", "visitor", "type-switch", "traversal"]
description: "Follow a configuration tree from validation to rendering to see how Visitor separates operations from data variants, and why a new node type still touches several places."
updated: 2026-11-27
translationKey: "go/visitor-and-operation-extensibility"
---

A configuration tree can contain several sections: report settings, output format, timeouts, and deployment region. As the system grows, we may need operations such as validation, text rendering, summaries, or policy checks. One option is to add a method to every node type. But as the number of operations grows, each new operation forces changes across multiple data types.

**Visitor** fits a situation where the node types change relatively little while the operations over them keep growing. A traverser knows how to `walk` the tree; each Visitor groups one operation in one place. This note uses a configuration tree that is validated before it is rendered, then follows what changes when a new node type is added.

You should know [functions](/en/notes/go/functions/), [error handling](/en/notes/go/errors/), and [interfaces](/en/notes/go/interfaces/). In the example, nodes hold data only; validation, traversal, and rendering are package or service logic.

## Two kinds of change have different costs

Suppose each node implements its own Validate and Render methods:

~~~go
type Section struct {
    Name     string
    Children []Node
}

type Setting struct {
    Key   string
    Value string
}
~~~

At first, letting each type process its own data can look straightforward. The difficulty appears when we add operations. If we add `ExportJSON`, `Search`, `EstimateCost`, and `Redact`, those methods have to appear on `Section` and `Setting`. If the structure gains a `Recipe` node or another kind, those places need updates too. The number of data variants and operations starts pulling the same set of structs in different directions.

We can evaluate the design with two separate questions:

| What is about to change? | Question to ask |
| --- | --- |
| Add an operation over existing nodes | Should the logic live on each node or be grouped by task? |
| Add a node type | How many traversals and operations must learn about the new type? |

Visitor favors the first question. It makes it possible to add an operation without putting another business method on every node type. In exchange, when the node structure changes, the Visitor contract and related operations need updates.

## The traverser and Visitor have different jobs

The book presents Visitor when we need to add operations to a Composite and preserving encapsulation is not the highest priority; that is a trade-off because Visitor needs access to element state. The appendix uses a restaurant Composite made of Menu, MenuItem, and Ingredient. Diners want nutrition information such as calories, protein, carbohydrates, and a health rating for both dishes and their ingredients. The first proposal is to add those methods to every Composite class. A new `Recipe` class would increase the number of places to change.

In the Visitor diagram, the Traverser knows the Composite structure and how to move through it. The Client asks a Visitor to perform a task; the Traverser brings the Visitor to each element, while the Visitor gathers the state needed to answer. To add an operation, the book centralizes its code in a new Visitor instead of adding similar calculations to every class.

That approach has a concrete cost. For a Visitor to read the data, the nodes must provide state, for example through `getState()`. This exposes more of the data surface to the Visitor and weakens encapsulation. If the Composite traversal changes, the Traverser and Visitors also need to understand the new structure. The book lists three benefits: add operations without changing the structure, add operations relatively easily, and centralize the operation code. Its two drawbacks are exposed state and a structure that is harder to change.

In Go, we can keep the intent without copying Java-style `double dispatch`. An interface can describe the node types a package allows; a `type switch` distinguishes concrete types in one place; a Visitor receives each node and performs one operation. The Go specification defines a `type switch` as comparing the dynamic type of an interface value with the types in its cases. Go does not check whether a switch covers every possible type, so a default branch and contract review still matter. The book describes the Visitor collecting state as the Traverser guides it through the Composite; the Client can then ask the Visitor to operate on that state. The Go example below chooses a more direct approach: each Visitor handles a node as the walker reaches it, so it does not keep an extra snapshot of the whole tree. If an operation needs to compare the entire tree across multiple passes or needs a consistent state over time, we must design a separate collection step rather than assume traversal created a snapshot.

## One configuration tree passes through validation and rendering

The example tree has three settings in order: the report timeout, output format, and deployment region. The node structure is a closed set of types within one package. `Node` fields are data; the marker method only identifies a type as belonging to the node set. A Visitor receives each node along with its path.

~~~mermaid
flowchart TD
    A[Client supplies the tree] --> B[Traverser runs Validator]
    B -->|invalid| C[Return error; skip render]
    B -->|valid| D[Traverser runs Renderer]
    D --> E[Return validated text]
~~~

~~~go
package configtree

import (
	"errors"
	"fmt"
	"strings"
)

const maxDepth = 64

type node interface {
	isNode()
}

type section struct {
	name     string
	children []node
}

func (*section) isNode() {}

type setting struct {
	key   string
	value string
}

func (*setting) isNode() {}

type visitor interface {
	visitSection(*section, string) error
	visitSetting(*setting, string) error
}

func walk(root node, v visitor) error {
	if v == nil {
		return errors.New("visitor is required")
	}
	return walkAt(root, v, "", 0, make(map[*section]bool))
}

func walkAt(n node, v visitor, parentPath string, depth int, active map[*section]bool) error {
	if n == nil {
		return errors.New("config tree contains a nil node")
	}
	if depth > maxDepth {
		return fmt.Errorf("config tree exceeds maximum depth %d", maxDepth)
	}

	switch current := n.(type) {
	case *section:
		if current == nil {
			return errors.New("config tree contains a nil section")
		}
		if active[current] {
			return fmt.Errorf("config tree contains a cycle at section %q", current.name)
		}
		active[current] = true
		defer delete(active, current)

		path := childPath(parentPath, current.name)
		if err := v.visitSection(current, path); err != nil {
			return err
		}
		for _, child := range current.children {
			if err := walkAt(child, v, path, depth+1, active); err != nil {
				return err
			}
		}
		return nil

	case *setting:
		if current == nil {
			return errors.New("config tree contains a nil setting")
		}
		return v.visitSetting(current, childPath(parentPath, current.key))

	default:
		return fmt.Errorf("unsupported config node type %T", n)
	}
}

func childPath(parent, name string) string {
	if parent == "" {
		return name
	}
	if name == "" {
		return parent
	}
	return parent + "." + name
}

type validator struct{}

func (validator) visitSection(s *section, _ string) error {
	if strings.TrimSpace(s.name) == "" {
		return errors.New("section name must not be blank")
	}
	return nil
}

func (validator) visitSetting(s *setting, path string) error {
	if strings.TrimSpace(s.key) == "" {
		return fmt.Errorf("%s: setting key must not be blank", path)
	}
	if strings.TrimSpace(s.value) == "" {
		return fmt.Errorf("%s: setting value must not be blank", path)
	}
	return nil
}

type renderer struct {
	lines []string
}

func (*renderer) visitSection(*section, string) error {
	return nil
}

func (r *renderer) visitSetting(s *setting, path string) error {
	r.lines = append(r.lines, fmt.Sprintf("%s = %q", path, s.value))
	return nil
}

func render(root node) (string, error) {
	if err := walk(root, validator{}); err != nil {
		return "", err
	}

	var output renderer
	if err := walk(root, &output); err != nil {
		return "", err
	}
	return strings.Join(output.lines, "\n"), nil
}

func example() (string, error) {
	root := &section{
		name: "report",
		children: []node{
			&setting{key: "timeout", value: "5s"},
			&section{
				name: "output",
				children: []node{
					&setting{key: "format", value: "json"},
					&setting{key: "region", value: "apac"},
				},
			},
		},
	}
	return render(root)
}
~~~

The two Visitors do different jobs. The `validator` checks that `section` names and `setting` keys and values are not blank. The `renderer` decides only how to represent a `setting` as a text line; it does not decide whether the data is valid. Rules belong in a Visitor or service, while `Section` and `Setting` only hold data fields and identify themselves as nodes.

The `walk` function is the Traverser. When it sees a `section`, it notifies the Visitor about that `section` and then walks the children in slice order. When it sees a `setting`, it sends the `setting` and its full path, such as `report.output.region`. This gives a predictable order: `section` report, `setting` timeout, `section` output, `setting` format, `setting` region. This is preorder traversal: process a parent before its children.

## Follow one run from input to result

For the valid tree above, `render` makes two passes:

| Pass | Visited nodes | What happens |
| --- | --- | --- |
| Validate | report, timeout, output, format, region | Each `section` name, key, and value is checked. |
| Render | report, timeout, output, format, region | The Visitor skips sections and joins the three settings in traversal order. |

The result is:

~~~text
report.timeout = "5s"
report.output.format = "json"
report.output.region = "apac"
~~~

The important point is that rendering begins only after the validation pass succeeds. Suppose region is changed to an empty string. The first pass reaches `report.output.region`, the `validator` returns an error at that path, `walk` stops, and the `renderer` is never called. The function returns an empty string with an error; it does not return two lines and leave the caller to assume that a partial configuration is valid.

This is an application decision, not a guarantee provided by Visitor itself. If a Visitor sends email, writes to a database, or mutates configuration while walking, it can create a side effect before reaching an invalid node. For side effects, validate everything first, collect a result before committing, or use an appropriate transaction boundary. The two passes also assume the tree does not change between validation and rendering. If another goroutine changes region after the first pass, the renderer may read data that was never validated. Immutable input or a read lock held across both passes makes this boundary clearer; a separate lock inside each walk is not enough.

## Adding an operation is easier than adding a node type

Suppose we add an `Audit` operation to count settings. We write a new Visitor with its own state; the nodes and `walk` do not change. The counting logic stays together, and traversal order remains the Traverser's responsibility. If we later need `YAML`, we can add a YAML renderer without changing validation rules.

| Change | Places to inspect in this design | Why |
| --- | --- | --- |
| Add `Audit` or `YAML` | Create a new Visitor | The walker already knows how to visit existing nodes. |
| Add a node such as `Include` | Add a node type; extend the visitor interface; add a case to `walk`; update every Visitor | A closed tree must declare the new node, the Traverser must know its children, and each operation must decide how to handle it. |

A Go `type switch` is not exhaustive: if we create `Include` but forget a case, the default branch catches it at runtime instead of the compiler proving that the switch is complete. Conversely, when we add `visitInclude` to the interface, every Visitor in the package must add that method before its type satisfies the interface. These mechanisms offer some protection, but do not replace review and behavioral checks.

Visitor therefore fits when the node set changes infrequently but the operations keep increasing. If nodes change often but operations are few, each new node forces changes across multiple Visitors. With a handful of node types and one operation, a small `type switch` in the service may be easier to read than a Visitor framework. The Google Go Style Guide recommends clarity, simplicity, and deliberate abstraction; a pattern's name alone is not a reason to add an interface.

## Tree limits and traversal cost

For a tree with n nodes, each pass calls the Visitor once per node. Counting visits alone, one traversal is O(n), assuming each callback is O(1). But this code also concatenates a path string for every node, so actual time depends on the total length of all paths; in a deep tree, path construction can take O(nh), where h is tree height. This example caps h at 64, bounding that path factor here; without the cap, a single long branch can make concatenation cost grow with depth. `render` makes two passes—validation and then rendering—so it makes 2n visits. Output memory grows with rendered bytes; recursion retains O(h) frames and may retain O(h²) active path characters in a deep tree because each frame receives a concatenated prefix.

The example caps depth at 64 and detects cycles through sections to avoid unbounded recursion. It is still an in-memory tree, not a safe `YAML` or JSON parser for large untrusted input. It does not cap node count or output bytes. If nodes or configuration come from a user, the service still needs product-specific limits for size, names, duplicate keys, and processing time. A shared subtree is visited once for every path to it; if the model should instead be a graph with unique node identities, its visiting rules must be defined explicitly.

A Visitor needs to read node data. In this code, node types and Visitors live in the same package, so a Visitor can read private fields. That hides fields from other packages but does not provide encapsulation between types inside the package; the node interface also closes the node set within this package. If callers should define Visitors outside the package, we must export the Visitor contract and traversal function, and provide a way to read state; in return, we commit to maintaining that API. We should not export every field merely to make the pattern convenient.

## Check your understanding

If we add a node type with an `Include` condition, list the places that must change. Try both conditions: a stable structure with more operations, and a frequently changing structure with only validation.

**Answer:** For `Include`, add its node type and marker, add its child rule to the Traverser, add a Visitor method, and update the `validator` and `renderer` to handle or reject it. Adding an operation such as `Audit` only adds a Visitor when the node set is unchanged. Visitor therefore suits a stable structure with many operations; a `type switch` or simpler service often suits a frequently changing structure with few operations. If the system only needs validation, consider whether a Visitor interface and separate Traverser make the path harder to follow than one traversal function.

## Sources

- *Head First Design Patterns*, 2nd Edition, Appendix “Leftover Patterns,” Visitor, PDF pp.652–653 (printed pp.614–615): nutrition scenario, Traverser, Visitor, getState diagram, benefits, and encapsulation/structure trade-offs.
- [Go Language Specification, Go 1.27 — Type switches](https://go.dev/ref/spec#Type_switches): a type switch compares an interface value's dynamic type against its cases.
- [Effective Go — Type switch](https://go.dev/doc/effective_go#type-switch): examples for testing concrete and interface types.
- [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html): clarity, simplicity, and deliberate abstraction.
- Related prerequisites: [interfaces](/en/notes/go/interfaces/), [error handling](/en/notes/go/errors/), and [functions](/en/notes/go/functions/).
