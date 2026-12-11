;;; sample.lsp — AutoLISP showcase for CAD & AutoLISP Preview
;;; Demonstrates syntax highlighting, outline, snippets and hover docs.
;;; Load with APPLOAD, then run DRAWGRID, COUNTLAYER or TAGNODES.

;;; ---------------------------------------------------------------------------
;;; Helper: midpoint between two points
(defun mid-point (p1 p2 / )
  (list (/ (+ (car p1) (car p2)) 2.0)
        (/ (+ (cadr p1) (cadr p2)) 2.0)
        (/ (+ (caddr p1) (caddr p2)) 2.0))
)

;;; ---------------------------------------------------------------------------
;;; Draw a rectangular grid of lines in the current UCS
;;; Command: DRAWGRID
(defun c:DRAWGRID ( / p1 p2 cols rows dx dy i j old-osmode)
  (setq old-osmode (getvar "OSMODE"))
  (setvar "OSMODE" 0)

  (setq p1 (getcorner "\nFirst corner: ")
        p2 (getcorner p1 "\nOpposite corner: "))

  (if (and p1 p2)
    (progn
      (setq cols (getint "\nNumber of columns <10>: "))
      (if (not cols) (setq cols 10))
      (setq rows (getint "\nNumber of rows <10>: "))
      (if (not rows) (setq rows 10))

      (setq dx (/ (- (car p2) (car p1)) (float cols))
            dy (/ (- (cadr p2) (cadr p1)) (float rows)))

      (setq i 0)
      (repeat (1+ cols)
        (command "_.LINE"
                 (list (+ (car p1) (* i dx)) (cadr p1))
                 (list (+ (car p1) (* i dx)) (cadr p2))
                 "")
        (setq i (1+ i))
      )

      (setq j 0)
      (repeat (1+ rows)
        (command "_.LINE"
                 (list (car p1) (+ (cadr p1) (* j dy)))
                 (list (car p2) (+ (cadr p1) (* j dy)))
                 "")
        (setq j (1+ j))
      )
    )
    (princ "\nCancelled.")
  )

  (setvar "OSMODE" old-osmode)
  (princ)
)

;;; ---------------------------------------------------------------------------
;;; Count entities on a layer
(defun c:COUNTLAYER ( / layer ss)
  (setq layer (getstring T "\nLayer name: "))
  (setq ss (ssget "_X" (list (cons 8 layer))))
  (if ss
    (princ (strcat "\nLayer " layer ": " (itoa (sslength ss)) " entities."))
    (princ (strcat "\nLayer " layer " is empty or missing."))
  )
  (princ)
)

;;; ---------------------------------------------------------------------------
;;; Tag every point-like entity with its coordinates
(defun c:TAGNODES ( / ss i ent pt txt)
  (setq ss (ssget "_X" '((0 . "POINT"))))
  (if ss
    (progn
      (setq i 0)
      (foreach ent (ssnamex ss)
        (princ)
      )
      (repeat (sslength ss)
        (setq ent (ssname ss i)
              pt  (cdr (assoc 10 (entget ent)))
              txt (strcat "P" (itoa (1+ i)) "  "
                          (rtos (car pt) 2 2) ", "
                          (rtos (cadr pt) 2 2)))
        (command "_.TEXT" pt 100 0 txt)
        (setq i (1+ i))
      )
    )
    (princ "\nNo POINT entities found.")
  )
  (princ)
)

;;; ---------------------------------------------------------------------------
;;; Sort a list of points by X then by Y
(defun sort-points (points)
  (vl-sort points
    (function (lambda (a b)
      (if (equal (car a) (car b) 1e-6)
        (< (cadr a) (cadr b))
        (< (car a) (car b))
      )
    ))
  )
)

;;; ---------------------------------------------------------------------------
;;; Write every layer name to a text file
(defun dump-layers (file / f table name)
  (setq table (tblnext "LAYER" T))
  (setq f (open file "w"))
  (if f
    (progn
      (while table
        (setq name (cdr (assoc 2 table)))
        (write-line name f)
        (setq table (tblnext "LAYER"))
      )
      (close f)
      (princ (strcat "\nWrote layer list to " file))
    )
    (princ "\nCannot open file.")
  )
  (princ)
)

(defun c:DUMPLAYERS ( / file)
  (setq file (getstring T "\nOutput file <C:/temp/layers.txt>: "))
  (if (= file "") (setq file "C:/temp/layers.txt"))
  (dump-layers file)
  (princ)
)

(princ "\nCAD & AutoLISP Preview sample loaded.")
(princ)
