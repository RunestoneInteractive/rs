// A short program in every language the code highlighter knows, for its
// tests. Each should exercise comments, strings, numbers and keywords.
export const samples = {
    python: 'class A:\n    def f(self, x=1):\n        """doc"""\n        return x + 2.5  # c\n',
    javascript:
        'function f(x) {\n  const s = `t${x}`; // c\n  return /re/g.test(s) ? 1 : "no";\n}\n',
    html: '<!-- c -->\n<p class="a" style="color: red" onclick="go(1)">hi &amp; bye</p>\n<script>let x = 1; // c</script>\n<style>p { color: blue; }</style>\n',
    css: "/* c */\n.a > p:hover { color: #fff; margin: 0 2px; }\n@media print { p { display: none } }\n",
    java: 'public class A {\n  // c\n  public static void main(String[] args) {\n    System.out.println("hi" + 1);\n  }\n}\n',
    cpp: '#include <iostream>\n// c\nint main() {\n  std::cout << "hi" << 1.5 << std::endl;\n  return 0;\n}\n',
    sql: "-- c\nSELECT name, count(*) FROM t WHERE x = 'a' AND y > 2 GROUP BY name;\n",
    kotlin: 'fun main() {\n    // c\n    val s: String = "hi"\n    println(s + 1)\n}\n',
    octave: "function y = f(x)\n  % c\n  y = x .^ 2 + 'str';\nend\n",
    gdscript:
        'extends Node2D\n@export var speed: float = 1.5\nfunc _ready():\n\t# c\n\tprint(&"name", $Sprite, PI)\n',
    go: 'package main\n// c\nfunc main() {\n\tfmt.Println("hi", 42)\n}\n',
    lua: '-- c\nlocal function f(x)\n  return x .. "s" + 1\nend\n',
    pascal: "program A;\n{ c }\nbegin\n  writeln('hi', 1);\nend.\n",
    perl: 'my $x = "hi"; # c\nprint $x . 1 if $x =~ /h/;\n',
    r: '# c\nf <- function(x) {\n  paste("hi", x + 1L)\n}\n',
    ruby: '# c\nclass A\n  def f(x = 1)\n    puts "hi #{x}", :sym, @y\n  end\nend\n',
    sas: "/* c */\ndata a;\n  set b;\n  x = 'hi' || 1;\nrun;\n",
    vb: 'Module A\n  \' c\n  Sub Main()\n    Console.WriteLine("hi" & 1)\n  End Sub\nEnd Module\n',
    vbscript: '\' c\nDim x\nx = "hi" & 1\nIf x <> "" Then MsgBox x\n',
    clojure: '; c\n(defn f [x] (str "hi" (+ x 1) :key))\n',
    commonlisp: '; c\n(defun f (x) (format t "hi ~a" (+ x 1)))\n',
    scheme: '; c\n(define (f x) (string-append "hi" (number->string (+ x 1))))\n',
    ocaml: '(* c *)\nlet f x = print_string "hi"; x + 1\n',
    fsharp: '// c\nlet f x = printfn "hi %d" (x + 1)\n',
    sml: '(* c *)\nfun f x = print ("hi" ^ Int.toString (x + 1))\n',
    stex: "% c\n\\section{Hi}\n$x^2 + 1$ and \\emph{text}\n",
    xml: '<?xml version="1.0"?>\n<!-- c -->\n<a b="c">text &amp; more</a>\n',
};
