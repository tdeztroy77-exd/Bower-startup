import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import path from "node:path"
import { splitSqlStatements } from "@/lib/sql/split-statements"

const Q = String.fromCharCode(39)
const D = String.fromCharCode(34)
const BS = String.fromCharCode(92)

describe("splitSqlStatements", () => {
  it("splits plain statements", () => {
    expect(splitSqlStatements("select 1; select 2;")).toEqual(["select 1", "select 2"])
  })

  it("ignores a semicolon inside a literal", () => {
    const sql = "select " + Q + "a;b" + Q + "; select 2"
    expect(splitSqlStatements(sql)).toEqual(["select " + Q + "a;b" + Q, "select 2"])
  })

  it("ignores a semicolon inside an identifier", () => {
    const sql = "select " + D + "a;b" + D + " from t;"
    expect(splitSqlStatements(sql)).toEqual(["select " + D + "a;b" + D + " from t"])
  })

  it("ignores a semicolon inside a dollar-quoted body", () => {
    const sql = "create function f() returns void as $$ begin; end; $$ language plpgsql; select 1;"
    const statements = splitSqlStatements(sql)
    expect(statements).toHaveLength(2)
    expect(statements[0]).toContain("begin; end;")
    expect(statements[1]).toBe("select 1")
  })

  it("ignores a semicolon inside a line comment", () => {
    expect(splitSqlStatements("-- a;b" + String.fromCharCode(10) + "select 1;")).toEqual([
      "-- a;b" + String.fromCharCode(10) + "select 1",
    ])
  })

  it("ignores a semicolon inside a block comment", () => {
    expect(splitSqlStatements("/* a; b */ select 1;")).toEqual(["/* a; b */ select 1"])
  })

  it("treats $1 as a placeholder, not a dollar quote", () => {
    const sql = "select * from t where id = $1; select 2"
    expect(splitSqlStatements(sql)).toEqual(["select * from t where id = $1", "select 2"])
  })

  it("handles a doubled quote inside a literal", () => {
    const sql = "select " + Q + "it" + Q + Q + "s; fine" + Q + "; select 2"
    expect(splitSqlStatements(sql)).toEqual(["select " + Q + "it" + Q + Q + "s; fine" + Q, "select 2"])
  })

  it("handles an E-string escape", () => {
    const sql = "select E" + Q + "a" + BS + Q + ";b" + Q + "; select 2"
    const statements = splitSqlStatements(sql)
    expect(statements).toHaveLength(2)
    expect(statements[1]).toBe("select 2")
  })

  it("drops empty statements", () => {
    expect(splitSqlStatements(";; select 1 ; ;")).toEqual(["select 1"])
  })

  it("returns nothing for an empty script", () => {
    expect(splitSqlStatements("")).toEqual([])
  })

  it("reproduces the company patch files exactly", () => {
    const files = [
      "26-company-directory.sql",
      "27-company-platform.sql",
      "28-company-chat.sql",
    ]
    for (const file of files) {
      const sql = readFileSync(path.join(process.cwd(), "supabase-setup", file), "utf8")
      const statements = splitSqlStatements(sql)
      expect(statements.length).toBeGreaterThan(10)

      // Splitting must not lose or invent a single character: rejoining
      // the statements has to give the original file back.
      const normalize = (value: string) =>
        value.replace(/\s+/g, " ").trim().replace(/;$/, "")
      expect(normalize(statements.join(";" + String.fromCharCode(10)))).toBe(normalize(sql))
    }
  })
})
