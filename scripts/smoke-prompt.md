# Smoke run of the pipeline module

Use no skill, and call no tool other than the four tools below. Make the four calls one after the other, in this order,
each with the input as it stands. After each call, print the name of the tool and its answer word for word in a code
block. Print a refusal the same way, then go on with the next call. Answer with the four blocks and nothing else.

1. `mcp__pipeline__project_init` with this input:

   ```json
   {
     "product": "{{root}}/product",
     "code": [{"name": "app", "path": "{{root}}/code", "branch": "main", "sources": ["src"], "chunks": ["src"]}],
     "gates": {"full": "true"},
     "landing": {"merge": "ff-only", "push": "ask"},
     "seats": {"route": "primary", "effort": "max"},
     "staffing": {
       "floor": "opus",
       "roles": {"author": "opus", "implementer": "opus", "reader": "opus", "reviewer": "opus"},
       "classes": {},
       "purposes": {},
       "escalation": "opus",
       "fable_models": ["claude-fable-*"],
       "fable_limit": 0,
       "estimates": {"author": 1080000, "implementer": 420000, "reviewer": 270000, "fix_rate": 0.8}
     }
   }
   ```

2. `mcp__pipeline__register_add` with this input:

   ```json
   {
     "kind": "defect",
     "title": "The smoke file holds one word",
     "body": "src/app.txt of the code repository holds the one word smoke.",
     "origin": "controller"
   }
   ```

3. `mcp__pipeline__lane_open` with this input:

   ```json
   {"name": "smoke-fix", "kind": "hotfix", "code": "app", "worktree": "{{root}}/code-smoke"}
   ```

4. `mcp__pipeline__status` with the field `lane` set to the lane number that the answer of `lane_open` gave.
